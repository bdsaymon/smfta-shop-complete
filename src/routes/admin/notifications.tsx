import { createFileRoute } from "@tanstack/react-router";
import { AdminResourcePage } from "@/components/dashboard/admin-resource-page";

export const Route = createFileRoute("/admin/notifications")({ component: NotificationsPage });
function NotificationsPage() {
  return <AdminResourcePage config={{ table: "notifications", bn: "নোটিফিকেশন সেন্টার", en: "Notification Center", readOnly: true, searchKey: "title", fields: [], columns: [{ key: "title", label: "শিরোনাম / Title" }, { key: "message", label: "বার্তা / Message" }, { key: "type", label: "ধরন / Type" }, { key: "read", label: "পঠিত / Read", type: "read" }, { key: "created_at", label: "তারিখ / Created", type: "date" }] }} />;
}
