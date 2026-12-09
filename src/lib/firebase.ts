import { getApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import {
  GoogleAuthProvider,
  getAuth,
  signInWithPopup,
  type Auth,
  type UserCredential,
} from "firebase/auth";
import {
  doc,
  getDocFromServer,
  getFirestore,
  type Firestore,
} from "firebase/firestore";
import {
  getDownloadURL,
  getStorage,
  ref as storageRef,
  uploadBytes,
  type FirebaseStorage,
} from "firebase/storage";
import firebaseAppletConfig from "../../firebase-applet-config.json";

export interface FirebaseConfigShape {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId?: string;
  storageBucket: string;
  messagingSenderId?: string;
  measurementId?: string;
}

const envConfig: Partial<FirebaseConfigShape> =
  typeof import.meta !== "undefined" && import.meta.env
    ? {
        projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || undefined,
        appId: import.meta.env.VITE_FIREBASE_APP_ID || undefined,
        apiKey: import.meta.env.VITE_FIREBASE_API_KEY || undefined,
        authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || undefined,
        firestoreDatabaseId: import.meta.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID || undefined,
        storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || undefined,
        messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || undefined,
      }
    : {};

export const firebaseConfig: FirebaseConfigShape = {
  projectId: envConfig.projectId || firebaseAppletConfig.projectId,
  appId: envConfig.appId || firebaseAppletConfig.appId,
  apiKey: envConfig.apiKey || firebaseAppletConfig.apiKey,
  authDomain: envConfig.authDomain || firebaseAppletConfig.authDomain,
  firestoreDatabaseId:
    envConfig.firestoreDatabaseId || firebaseAppletConfig.firestoreDatabaseId || "(default)",
  storageBucket: envConfig.storageBucket || firebaseAppletConfig.storageBucket,
  messagingSenderId: envConfig.messagingSenderId || firebaseAppletConfig.messagingSenderId,
  measurementId: firebaseAppletConfig.measurementId || "",
};

export const app: FirebaseApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

export const db: Firestore =
  firebaseConfig.firestoreDatabaseId && firebaseConfig.firestoreDatabaseId !== "(default)"
    ? getFirestore(app, firebaseConfig.firestoreDatabaseId)
    : getFirestore(app);

export const auth: Auth = getAuth(app);
export const storage: FirebaseStorage = getStorage(app);

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: "select_account" });

export async function signInWithGooglePopup(): Promise<UserCredential> {
  return signInWithPopup(auth, googleProvider);
}

export enum OperationType {
  CREATE = "create",
  UPDATE = "update",
  DELETE = "delete",
  LIST = "list",
  GET = "get",
  WRITE = "write",
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const currentUser = auth?.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: currentUser?.uid,
      email: currentUser?.email,
      emailVerified: currentUser?.emailVerified,
      isAnonymous: currentUser?.isAnonymous,
      tenantId: currentUser?.tenantId,
      providerInfo:
        currentUser?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) || [],
    },
    operationType,
    path,
  };
  console.error("Firestore Error: ", JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

let connectionTested = false;

export async function testConnection(): Promise<boolean> {
  if (connectionTested) return true;
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, "test", "connection"));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes("the client is offline")) {
      console.error("Please check your Firebase configuration. The client appears to be offline.");
      return false;
    }
    return true;
  }
}

if (typeof window !== "undefined") {
  void testConnection();
}

export type FirebaseStorageNamespace =
  | "products"
  | "categories"
  | "banners"
  | "offers"
  | "branding"
  | "user-uploads"
  | "support-attachments";

export function resolveFirebaseStorageFolder(
  bucketOrHint: string,
  filePath?: string,
): FirebaseStorageNamespace {
  const combined = `${bucketOrHint}/${filePath || ""}`.toLowerCase();
  if (combined.includes("categor")) return "categories";
  if (combined.includes("banner") || combined.includes("slider")) return "banners";
  if (combined.includes("offer") || combined.includes("popup")) return "offers";
  if (combined.includes("brand") || combined.includes("logo") || combined.includes("favicon")) {
    return "branding";
  }
  if (combined.includes("support") || combined.includes("chat") || combined.includes("ticket")) {
    return "support-attachments";
  }
  if (combined.includes("user") || combined.includes("avatar") || combined.includes("receipt")) {
    return "user-uploads";
  }
  return "products";
}

export function normalizeFirebaseStoragePath(
  bucketName: string,
  rawPath: string,
): { folder: FirebaseStorageNamespace; fullPath: string } {
  const clean = rawPath.replace(/^\/+/, "").replace(/\.\./g, "");
  const knownFolders: FirebaseStorageNamespace[] = [
    "products",
    "categories",
    "banners",
    "offers",
    "branding",
    "user-uploads",
    "support-attachments",
  ];
  for (const f of knownFolders) {
    if (clean.startsWith(`${f}/`)) {
      return { folder: f, fullPath: clean };
    }
  }
  const folder = resolveFirebaseStorageFolder(bucketName, clean);
  return {
    folder,
    fullPath: `${folder}/${clean}`,
  };
}

export async function uploadBytesToFirebaseStorage(params: {
  bucketName: string;
  path: string;
  data: Uint8Array | Blob | ArrayBuffer;
  contentType?: string;
}): Promise<{ storagePath: string; downloadUrl: string; folder: FirebaseStorageNamespace }> {
  const { folder, fullPath } = normalizeFirebaseStoragePath(params.bucketName, params.path);
  const fileRef = storageRef(storage, fullPath);
  const metadata = params.contentType ? { contentType: params.contentType } : undefined;
  const uploadResult = await uploadBytes(fileRef, params.data, metadata);
  const downloadUrl = await getDownloadURL(uploadResult.ref);
  return {
    storagePath: fullPath,
    downloadUrl,
    folder,
  };
}
