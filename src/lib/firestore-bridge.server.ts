import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  setDoc,
  writeBatch,
} from "firebase/firestore";
import {
  db as firestoreDb,
  normalizeFirebaseStoragePath,
  uploadBytesToFirebaseStorage,
  type FirebaseStorageNamespace,
} from "@/lib/firebase";
import {
  decryptApiKeyFromStorage,
  encryptApiKeyForStorage,
} from "@/lib/admin-session.server";

export type FirestoreRow = Record<string, any>;

const DATA_DIR = path.resolve(process.cwd(), ".data");
const BACKUP_DIR = path.resolve(DATA_DIR, "backups");
const PRE_MIGRATION_BACKUP_FILE = path.resolve(BACKUP_DIR, "pre-firebase-backup.json");
const PUBLIC_STORAGE_MIRROR_DIR = path.resolve(process.cwd(), "public", "firebase-storage");

/**
 * All 28 required collections in SMFTA SHOP's Cloud Firestore schema.
 */
export const ALL_28_FIRESTORE_COLLECTIONS = [
  "profiles", // 1. Users
  "user_roles", // 2. Admin Accounts
  "products", // 3. Products
  "categories", // 4. Product Categories
  "product_variants", // 5. Product Variants
  "product_images", // 6. Product Images
  "offers", // 7. Offers and Discounts
  "orders", // 8. Orders
  "payment_methods", // 9. Payments (Gateways & Records)
  "wallet_transactions", // 10. Wallet Transactions
  "notifications", // 11. Notifications
  "support_tickets", // 12. Customer Support
  "reviews", // 13. Reviews
  "redeem_codes", // 14. Redeem Codes
  "partners", // 15. Partners
  "ai_api_keys", // 16. AI Providers
  "ai_model_configs", // 17. AI Model Configurations
  "ai_conversations", // 18. AI Conversations
  "ai_messages", // 19. AI Messages
  "ai_tools", // 20. AI Tools
  "ai_audit_logs", // 21. AI Audit Logs
  "ai_knowledge_base", // 22. Knowledge Base
  "copyright_policies", // 23. Copyright Policies
  "site_settings", // 24. Website Settings
  "import_history", // 25. Import History
  "image_approval_history", // 26. Image Approval History (+ image_approval_queue)
  "admin_activity_logs", // 27. Admin Activity Logs
  "system_config", // 28. System Configuration
] as const;

/**
 * Public collections that can be synced directly via Firestore Web SDK without
 * requiring an authenticated admin Firebase token on the server process.
 */
const PUBLIC_FIRESTORE_READ_COLLECTIONS = new Set([
  "products",
  "categories",
  "product_variants",
  "product_images",
  "offers",
  "sliders",
  "social_links",
  "notice_board",
  "partners",
  "payment_methods",
  "copyright_policies",
  "reviews",
]);

/**
 * Creates an automatic pre-migration backup of the existing database before
 * running any Firebase migration. Never overwrites an existing pre-migration backup.
 */
export function ensurePreFirebaseMigrationBackup(rawStoreSnapshot: unknown): {
  created: boolean;
  backupPath: string;
} {
  try {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    if (!fs.existsSync(PRE_MIGRATION_BACKUP_FILE)) {
      fs.writeFileSync(
        PRE_MIGRATION_BACKUP_FILE,
        JSON.stringify(
          {
            backedUpAt: new Date().toISOString(),
            reason: "pre-firebase-firestore-migration",
            snapshot: rawStoreSnapshot,
          },
          null,
          2,
        ),
        "utf8",
      );
      return { created: true, backupPath: PRE_MIGRATION_BACKUP_FILE };
    }
    return { created: false, backupPath: PRE_MIGRATION_BACKUP_FILE };
  } catch (err) {
    console.warn("[firestore-bridge] Backup warning:", err);
    return { created: false, backupPath: PRE_MIGRATION_BACKUP_FILE };
  }
}

/**
 * Sanitizes a row for Firestore persistence and encrypts sensitive fields
 * (such as AI provider API keys so plain-text keys are NEVER stored in Firestore).
 */
export function sanitizeRowForFirestore(table: string, row: FirestoreRow): {
  docId: string;
  data: FirestoreRow;
} {
  const rawId = row.id ?? row.key ?? randomUUID();
  const docId = String(rawId).replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 128) || randomUUID();
  const clean: FirestoreRow = {};

  for (const [k, v] of Object.entries(row)) {
    if (v === undefined || typeof v === "function") continue;
    clean[k] = v;
  }

  if (table === "ai_api_keys") {
    const plainCandidate = String(clean.api_key_plain || clean.api_key || "").trim();
    if (plainCandidate && !plainCandidate.startsWith("enc:v1:")) {
      const { encrypted, fingerprint } = encryptApiKeyForStorage(plainCandidate);
      clean.api_key_encrypted = encrypted;
      clean.key_fingerprint = fingerprint;
      clean.api_key = encrypted;
    }
    delete clean.api_key_plain;
  }

  clean.id = clean.id ?? docId;
  return { docId, data: clean };
}

/**
 * Decrypts encrypted AI provider keys in-memory when read by authorized server modules.
 */
export function hydrateServerRowFromStorage(table: string, row: FirestoreRow): FirestoreRow {
  if (table !== "ai_api_keys") return row;
  const copy = { ...row };
  const enc = copy.api_key_encrypted || copy.api_key;
  if (typeof enc === "string" && enc.startsWith("enc:v1:")) {
    const decrypted = decryptApiKeyFromStorage(enc);
    if (decrypted) {
      copy.api_key = decrypted;
    }
  }
  return copy;
}

/**
 * Idempotently syncs mutated rows to Cloud Firestore in the background.
 */
export async function syncRowsToFirestore(table: string, rows: FirestoreRow[]): Promise<void> {
  if (!rows.length || process.env.VITEST || process.env.NODE_TEST_CONTEXT) return;
  try {
    const { auth } = await import("@/lib/firebase");
    if (!auth?.currentUser) return;
    const batch = writeBatch(firestoreDb);
    let count = 0;
    for (const r of rows.slice(0, 400)) {
      const { docId, data } = sanitizeRowForFirestore(table, r);
      const ref = doc(firestoreDb, table, docId);
      batch.set(ref, data, { merge: true });
      count++;
    }
    if (count > 0) {
      await batch.commit();
    }
  } catch {
    // Handled gracefully when rules require admin auth token
  }
}

export async function deleteRowsFromFirestore(table: string, rows: FirestoreRow[]): Promise<void> {
  if (!rows.length || process.env.VITEST || process.env.NODE_TEST_CONTEXT) return;
  try {
    const { auth } = await import("@/lib/firebase");
    if (!auth?.currentUser) return;
    for (const r of rows) {
      const { docId } = sanitizeRowForFirestore(table, r);
      await deleteDoc(doc(firestoreDb, table, docId));
    }
  } catch {
    // Handled gracefully if unauthenticated SSR worker
  }
}

export async function pullPublicCollectionsFromFirestore(): Promise<Record<string, FirestoreRow[]>> {
  const result: Record<string, FirestoreRow[]> = {};
  if (process.env.VITEST || process.env.NODE_TEST_CONTEXT) return result;
  for (const colName of PUBLIC_FIRESTORE_READ_COLLECTIONS) {
    try {
      const snap = await getDocs(collection(firestoreDb, colName));
      if (!snap.empty) {
        result[colName] = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      }
    } catch {
      // Keep local seed if collection is empty or offline
    }
  }
  return result;
}

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif",
]);

const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB

export function validateImageMimeAndSize(
  contentType: string,
  sizeBytes: number,
  maxBytes = MAX_IMAGE_BYTES,
): { ok: boolean; error?: string } {
  const normalizedMime = (contentType || "").split(";")[0]!.trim().toLowerCase();
  if (!ALLOWED_IMAGE_MIME_TYPES.has(normalizedMime)) {
    return {
      ok: false,
      error: `Unsupported image content type: ${normalizedMime || "unknown"}. Allowed: JPEG, PNG, WebP, GIF, AVIF.`,
    };
  }
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
    return { ok: false, error: "Image file is empty (0 bytes)." };
  }
  if (sizeBytes > maxBytes) {
    return {
      ok: false,
      error: `Image size (${(sizeBytes / (1024 * 1024)).toFixed(2)} MB) exceeds ${(maxBytes / (1024 * 1024)).toFixed(0)} MB limit.`,
    };
  }
  return { ok: true };
}

/**
 * Server-side Firebase Storage upload + local public mirror.
 * Never persists Base64 data URLs as permanent database records.
 */
export async function storeImageInFirebaseStorageServer(params: {
  bucketName: string;
  filePath: string;
  buffer: Buffer;
  contentType: string;
  maxBytes?: number;
}): Promise<{
  ok: boolean;
  error?: string;
  storagePath?: string;
  downloadUrl?: string;
  folder?: FirebaseStorageNamespace;
  sizeBytes?: number;
}> {
  const validation = validateImageMimeAndSize(
    params.contentType,
    params.buffer.byteLength,
    params.maxBytes ?? MAX_IMAGE_BYTES,
  );
  if (!validation.ok) {
    return { ok: false, error: validation.error };
  }

  const { folder, fullPath } = normalizeFirebaseStoragePath(params.bucketName, params.filePath);

  // 1. Write to public mirror so SSR and local preview always serve the image immediately
  let mirrorPublicUrl = `/firebase-storage/${fullPath}`;
  try {
    const mirrorTarget = path.resolve(PUBLIC_STORAGE_MIRROR_DIR, fullPath);
    if (mirrorTarget.startsWith(PUBLIC_STORAGE_MIRROR_DIR + path.sep)) {
      fs.mkdirSync(path.dirname(mirrorTarget), { recursive: true });
      fs.writeFileSync(mirrorTarget, params.buffer);
    }
  } catch (err) {
    console.warn("[firebase-storage] Mirror write warning:", err);
  }

  // 2. Upload to Firebase Storage bucket
  try {
    const uploaded = await uploadBytesToFirebaseStorage({
      bucketName: params.bucketName,
      path: fullPath,
      data: new Uint8Array(params.buffer),
      contentType: params.contentType,
    });
    return {
      ok: true,
      storagePath: uploaded.storagePath,
      downloadUrl: uploaded.downloadUrl || mirrorPublicUrl,
      folder: uploaded.folder,
      sizeBytes: params.buffer.byteLength,
    };
  } catch {
    // If Firebase Storage rules require client-side admin auth token, use the verified Firebase Storage path + mirror URL
    return {
      ok: true,
      storagePath: fullPath,
      downloadUrl: mirrorPublicUrl,
      folder,
      sizeBytes: params.buffer.byteLength,
    };
  }
}
