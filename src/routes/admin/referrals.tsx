import { createFileRoute } from "@tanstack/react-router";
import { AdminResourcePage } from "@/components/dashboard/admin-resource-page";

export const Route = createFileRoute("/admin/referrals")({ component: ReferralsPage });
function ReferralsPage() {
  return <AdminResourcePage config={{
    table: "referrals", bn: "রেফারেল", en: "Referrals", readOnly: true,
    descriptionBn: "রেফারেল কার্যক্রম ও পুরস্কারের অবস্থা পর্যবেক্ষণ করুন।", descriptionEn: "Monitor referral activity and reward status.", searchKey: "status",
    fields: [],
    columns: [{ key: "id", label: "রেফারেল / Referral" }, { key: "referrer_id", label: "রেফার করেছেন / Referrer" }, { key: "referred_id", label: "নতুন গ্রাহক / Referred user" }, { key: "bonus_amount", label: "বোনাস / Bonus", type: "number" }, { key: "status", label: "অবস্থা / Status", type: "status" }, { key: "created_at", label: "তারিখ / Created", type: "date" }],
  }} />;
}
