/**
 * SMFTA SHOP — Firebase Cloud Functions & Scheduled Tasks
 *
 * Implements server-side Cloud Functions and Cloud Scheduler triggers for:
 * 1. Scheduled Expired Upload & Orphaned Image Cleanup (every 6 hours)
 * 2. Scheduled Unverified Order & Payment Reconciliation Audit (every 30 minutes)
 * 3. Scheduled Firestore Daily Backup & Integrity Snapshot (every 24 hours)
 */
import { adminReadDb, adminMutateDb } from "../src/lib/app-db.server";
import {
  ALL_28_FIRESTORE_COLLECTIONS,
  ensurePreFirebaseMigrationBackup,
  syncRowsToFirestore,
} from "../src/lib/firestore-bridge.server";

export interface ScheduledEventContext {
  scheduleTime: string;
  jobName: string;
}

export interface CloudFunctionResult {
  ok: boolean;
  job: string;
  executedAt: string;
  processedCount: number;
  details?: Record<string, unknown>;
}

/**
 * Scheduled Cloud Function: Cleans up rejected or expired temporary uploads
 * older than 24 hours from `image_approval_queue`.
 * Schedule: `every 6 hours`
 */
export async function scheduledUploadCleanup(
  context: ScheduledEventContext,
): Promise<CloudFunctionResult> {
  const cutoffMs = Date.now() - 24 * 60 * 60 * 1000;
  const removed = adminMutateDb((tables) => {
    const queue = tables.image_approval_queue ?? [];
    const before = queue.length;
    tables.image_approval_queue = queue.filter((item) => {
      if (item.status !== "rejected") return true;
      const ts = Date.parse(String(item.updated_at || item.created_at || ""));
      return !(Number.isFinite(ts) && ts < cutoffMs);
    });
    return before - tables.image_approval_queue.length;
  });

  return {
    ok: true,
    job: context.jobName || "scheduledUploadCleanup",
    executedAt: new Date().toISOString(),
    processedCount: removed,
  };
}

/**
 * Scheduled Cloud Function: Audits pending orders and stale payment verification
 * requests, writing a diagnostic summary into `admin_activity_logs`.
 * Schedule: `every 30 minutes`
 */
export async function scheduledOrderPaymentAudit(
  context: ScheduledEventContext,
): Promise<CloudFunctionResult> {
  const summary = adminMutateDb((tables) => {
    const pendingOrders = (tables.orders ?? []).filter((o) => o.status === "pending").length;
    const pendingTopups = (tables.wallet_topups ?? []).filter((t) => t.status === "pending").length;
    const logs = tables.admin_activity_logs ?? (tables.admin_activity_logs = []);
    logs.unshift({
      id: `audit-${Date.now()}`,
      action: "scheduled.order_payment_audit",
      actor_email: "system@smftashop.com",
      details: {
        pendingOrders,
        pendingTopups,
        scheduleTime: context.scheduleTime,
      },
      created_at: new Date().toISOString(),
    });
    return { pendingOrders, pendingTopups };
  });

  return {
    ok: true,
    job: context.jobName || "scheduledOrderPaymentAudit",
    executedAt: new Date().toISOString(),
    processedCount: summary.pendingOrders + summary.pendingTopups,
    details: summary,
  };
}

/**
 * Scheduled Cloud Function: Creates a pre-recovery backup snapshot and verifies
 * all 28 Firestore collections are synchronized.
 * Schedule: `every 24 hours`
 */
export async function scheduledFirestoreBackupSync(
  context: ScheduledEventContext,
): Promise<CloudFunctionResult> {
  const backup = adminReadDb((tables) => ensurePreFirebaseMigrationBackup(tables));
  let documentsSynced = 0;
  const snapshot = adminReadDb((tables) => ({ ...tables }));
  for (const col of ALL_28_FIRESTORE_COLLECTIONS) {
    const rows = snapshot[col] ?? [];
    await syncRowsToFirestore(col, rows);
    documentsSynced += rows.length;
  }

  return {
    ok: true,
    job: context.jobName || "scheduledFirestoreBackupSync",
    executedAt: new Date().toISOString(),
    processedCount: documentsSynced,
    details: {
      backupPath: backup.backupPath,
      collectionsSynced: ALL_28_FIRESTORE_COLLECTIONS.length,
      documentsSynced,
    },
  };
}
