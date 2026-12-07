import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { FormEvent, useEffect, useState } from "react";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { ASelect, ATextarea } from "@/components/admin/controls";
import { Flag, Loader2 } from "lucide-react";
import { siteUrl } from "@/lib/site-url";

export const Route = createFileRoute("/report")({
  head: () => ({
    meta: [
      { title: "অভিযোগ এবং সমস্যা — MSFTA SHOP" },
      {
        name: "description",
        content: "MSFTA SHOP-এ কোনো সমস্যা হলে এখানে অভিযোগ জানান।",
      },
      { property: "og:title", content: "অভিযোগ এবং সমস্যা — MSFTA SHOP" },
      { property: "og:type", content: "website" },
      { property: "og:url", content: siteUrl("/report") },
    ],
    links: [{ rel: "canonical", href: siteUrl("/report") }],
  }),
  component: ReportPage,
});

const PROBLEM_TYPES = [
  { value: "money-deducted", label: "Money deducted but no order placed" },
  { value: "trxid", label: "Transaction ID not working" },
  { value: "order-failed", label: "Order failed and no diamonds received" },
  { value: "social-not-completing", label: "Social-media likes/follows/views order not completing" },
  { value: "completed-no-diamonds", label: "Order completed but no diamonds received" },
  { value: "other", label: "Other problem" },
] as const;

/**
 * v6 — Report page (reference style: heading + problem-type dropdown).
 * Submitting opens a real support ticket in the same support_tickets table
 * the /support page uses, with the problem type written into the
 * description (that table has no category column). Logged-out visitors are
 * sent to login first — tickets need an account.
 */
function ReportPage() {
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const [problemType, setProblemType] = useState<string>("money-deducted");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      navigate({ to: "/auth", search: { mode: "login" }, replace: true });
    }
  }, [user, authLoading, navigate]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const text = message.trim();
    if (text.length < 3) {
      setError("সমস্যাটি সংক্ষেপে লিখুন (কমপক্ষে ৩ অক্ষর)।");
      return;
    }
    setSubmitting(true);
    setError(null);
    setNotice(null);
    const label =
      PROBLEM_TYPES.find((c) => c.value === problemType)?.label ?? problemType;
    const { error: insertError } = await (supabase as any).from("support_tickets").insert({
      user_id: user.id,
      subject: `অভিযোগ: ${label}`,
      description: `বিভাগ: ${label}\n\n${text}`,
      status: "open",
      priority: "normal",
    });
    setSubmitting(false);
    if (insertError) {
      setError(`অভিযোগ পাঠানো যায়নি: ${insertError.message}`);
      return;
    }
    setMessage("");
    setNotice("✅ অভিযোগ পাঠানো হয়েছে — সাপোর্ট টিম উত্তর দিলে সাপোর্ট পেজে দেখতে পাবেন।");
  };

  if (authLoading || !user) {
    return (
      <div className="container mx-auto px-4 py-10 text-center text-muted-foreground">
        লোড হচ্ছে…
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-[700px] px-4 py-8 pb-28 animate-in fade-in duration-500">
      <h1 className="text-3xl font-black tracking-tight text-[#111827]">
        অভিযোগ এবং সমস্যা
      </h1>
      <p className="mt-2 text-sm leading-relaxed text-[#6B7280]">
        ওয়েবসাইটে কোন সমস্যা থাকলে এখানে অভিযোগ জানাতে পারে।
      </p>

      <form onSubmit={submit} className="mt-8 space-y-5">
        <div className="space-y-1.5">
          <Label className="text-sm font-bold">আপনি কি ধরনের সমস্যার সম্মুখীন হয়েছেন?</Label>
          <ASelect
            value={problemType}
            onChange={setProblemType}
            placeholder="সমস্যার ধরন নির্বাচন করুন"
            options={PROBLEM_TYPES.map((c) => ({ value: c.value, label: c.label }))}
          />
        </div>
        <div className="space-y-1.5">
          <Label className="text-sm font-bold">সমস্যার বিবরণ</Label>
          <ATextarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="অর্ডার আইডি (যদি থাকে) ও সমস্যাটি লিখুন…"
            rows={5}
          />
        </div>
        {error && <p className="text-sm font-semibold text-rose-600">{error}</p>}
        {notice && <p className="text-sm font-semibold text-emerald-700">{notice}</p>}
        <Button
          type="submit"
          disabled={submitting}
          className="h-12 w-full gap-2 rounded-xl bg-[#ED1C24] text-base font-bold text-white hover:bg-[#C81E1E]"
        >
          {submitting ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Flag className="h-4 w-4" />
          )}
          {submitting ? "পাঠানো হচ্ছে…" : "অভিযোগ পাঠান"}
        </Button>
      </form>

      <p className="mt-6 text-center text-sm text-[#6B7280]">
        দ্রুত সাহায্য লাগলে{" "}
        <Link to="/support" className="font-bold text-[#ED1C24] hover:underline">
          সাপোর্ট পেজে
        </Link>{" "}
        মেসেজ করুন।
      </p>
    </div>
  );
}
