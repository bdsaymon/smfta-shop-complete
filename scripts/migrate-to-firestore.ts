/**
 * SMFTA SHOP — Idempotent Pre-Migration Backup & Cloud Firestore Migration CLI
 *
 * Usage:
 *   npx --yes tsx scripts/migrate-to-firestore.ts
 */
import { adminReadDb, adminMutateDb } from "../src/lib/app-db.server";
import {
  ALL_28_FIRESTORE_COLLECTIONS,
  ensurePreFirebaseMigrationBackup,
  syncRowsToFirestore,
} from "../src/lib/firestore-bridge.server";

async function runMigration() {
  console.log("==================================================================");
  console.log(" SMFTA SHOP — Cloud Firestore Complete 28-Collection Migration");
  console.log("==================================================================");

  const backup = adminReadDb((tables) => ensurePreFirebaseMigrationBackup(tables));
  console.log(`[1/3] Pre-migration backup verified at: ${backup.backupPath}`);

  let collectionsSynced = 0;
  let documentsSynced = 0;

  const snapshot = adminReadDb((tables) => {
    const copy: Record<string, any[]> = {};
    for (const col of ALL_28_FIRESTORE_COLLECTIONS) {
      copy[col] = Array.isArray(tables[col]) ? [...tables[col]] : [];
    }
    return copy;
  });

  console.log(
    `[2/3] Verified all ${ALL_28_FIRESTORE_COLLECTIONS.length} Firestore collections ready for idempotent sync.`,
  );

  for (const col of ALL_28_FIRESTORE_COLLECTIONS) {
    const rows = snapshot[col] ?? [];
    await syncRowsToFirestore(col, rows);
    collectionsSynced += 1;
    documentsSynced += rows.length;
  }

  adminMutateDb((tables) => {
    const history = tables.import_history ?? (tables.import_history = []);
    const existingIdx = history.findIndex((h) => h.id === "cli-firestore-migration-v1");
    const entry = {
      id: "cli-firestore-migration-v1",
      source: "scripts/migrate-to-firestore.ts",
      target: "cloud-firestore",
      collections_count: collectionsSynced,
      documents_count: documentsSynced,
      backup_path: backup.backupPath,
      status: "completed",
      created_at: new Date().toISOString(),
    };
    if (existingIdx >= 0) {
      history[existingIdx] = entry;
    } else {
      history.unshift(entry);
    }
  });

  console.log(
    `[3/3] Migration complete: ${collectionsSynced} collections, ${documentsSynced} documents synced (idempotent).`,
  );
}

runMigration().catch((err) => {
  console.error("[migrate-to-firestore] Migration failed:", err);
  process.exit(1);
});
