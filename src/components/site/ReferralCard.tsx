import { useEffect, useState } from "react";
import { Gift, Copy, Share2, Users, CheckCircle2, Clock, Sparkles } from "lucide-react";
import { useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useSiteUrl } from "@/lib/price";
import { getMyReferrals } from "@/lib/referrals.functions";

type Referral = {
  id: string;
  status: string;
  bonus_amount: number;
  created_at: string;
  rewarded_at: string | null;
  referred_name?: string;
  referred_spent?: number;
  spend_threshold?: number;
};

export function ReferralCard() {
  const { user } = useAuth();
  const { t } = useTranslation();
  const [code, setCode] = useState<string>("");
  const [referrals, setReferrals] = useState<Referral[]>([]);
  const siteUrl = useSiteUrl();

  const load = () => {
    if (!user) return;
    supabase
      .from("profiles")
      .select("referral_code")
      .eq("id", user.id)
      .maybeSingle()
      .then(({ data }) => {
        setCode((data as { referral_code?: string } | null)?.referral_code ?? "");
      });
    getMyReferrals()
      .then((rows) => setReferrals((rows as Referral[]) ?? []))
      .catch(() => setReferrals([]));
  };

  useEffect(() => {
    if (!user) return;
    load();
    const channel = supabase
      .channel(`ref-${user.id}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "referrals", filter: `referrer_id=eq.${user.id}` },
        () => load(),
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  if (!user) return null;

  const origin =
    (siteUrl && siteUrl.trim().replace(/\/$/, "")) ||
    (typeof window !== "undefined" ? window.location.origin : "");
  const link = origin ? `${origin}/?ref=${code}` : "";

  const rewarded = referrals.filter((r) => r.status === "rewarded");
  const pending = referrals.filter((r) => r.status === "pending");
  const totalEarned = rewarded.reduce((s, r) => s + Number(r.bonus_amount || 0), 0);
  const threshold = Number(referrals[0]?.spend_threshold ?? 100);

  const copy = (v: string, label: string) => {
    navigator.clipboard.writeText(v).then(() => toast.success(label));
  };

  const share = async () => {
    const text = t("referral.shareMessage", { code, link });
    if (navigator.share) {
      try {
        await navigator.share({ title: "MSFTA SHOP", text, url: link });
      } catch {
        // cancelled
      }
    } else {
      copy(text, t("referral.shareCopied"));
    }
  };

  return (
    <section className="neu p-6">
      <div className="mb-5 flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-lg font-bold tracking-tight">
          <Gift className="h-5 w-5 text-primary" /> {t("referral.title")}
        </h2>
        <span className="rounded-full bg-primary/10 px-2.5 py-1 text-[10px] font-black uppercase tracking-wider text-primary">
          <Sparkles className="me-1 inline h-3 w-3" /> {t("referral.bonusEach")}
        </span>
      </div>

      <p className="text-xs text-muted-foreground">{t("referral.explain")}</p>
      <p className="mt-1.5 text-xs font-semibold text-foreground">
        Task: your invited friend must spend ৳{threshold} in orders — then your bonus is credited
        automatically.
      </p>

      <div className="mt-4">
        <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
          {t("referral.yourCode")}
        </div>
        <div className="flex items-center gap-2 rounded-2xl bg-primary/5 p-3">
          <div className="flex-1 font-mono text-xl font-black tracking-[0.2em] text-primary">
            {code || "—"}
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => copy(code, t("referral.codeCopied"))}
            className="gap-1.5"
          >
            <Copy className="h-3.5 w-3.5" /> {t("common.copy")}
          </Button>
        </div>
      </div>

      <div className="mt-3">
        <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
          {t("referral.inviteLink")}
        </div>
        <div className="flex items-center gap-2 rounded-2xl bg-muted p-3">
          <div className="min-w-0 flex-1 truncate text-xs font-medium text-foreground">{link}</div>
          <Button size="sm" onClick={share} className="gap-1.5">
            <Share2 className="h-3.5 w-3.5" /> {t("common.share")}
          </Button>
        </div>
      </div>

      <div className="mt-5 grid grid-cols-3 gap-2">
        <StatBox icon={Users} value={referrals.length} label={t("referral.invited")} />
        <StatBox icon={Clock} value={pending.length} label={t("referral.pending")} />
        <StatBox icon={CheckCircle2} value={`${totalEarned}`} label={t("referral.earnedSar")} />
      </div>

      {referrals.length > 0 && (
        <div className="mt-5">
          <div className="mb-2 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
            {t("referral.recent")}
          </div>
          <div className="space-y-2">
            {referrals.slice(0, 5).map((r) => (
              <div
                key={r.id}
                className="rounded-xl bg-muted px-3 py-2 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <Users className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    <span className="truncate font-bold">{r.referred_name ?? "User"}</span>
                    <span className="shrink-0 text-muted-foreground">
                      {new Date(r.created_at).toLocaleDateString()}
                    </span>
                  </div>
                  {r.status === "rewarded" ? (
                    <span className="flex shrink-0 items-center gap-1 rounded-full bg-success/15 px-2 py-0.5 font-bold text-success">
                      <CheckCircle2 className="h-3 w-3" /> +{r.bonus_amount} {t("common.currency")}
                    </span>
                  ) : (
                    <span className="flex shrink-0 items-center gap-1 rounded-full bg-warning/20 px-2 py-0.5 font-bold text-warning-foreground">
                      <Clock className="h-3 w-3" /> {t("referral.pending")}
                    </span>
                  )}
                </div>
                <div className="mt-1.5 flex items-center gap-2">
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-background">
                    <div
                      className="h-full rounded-full bg-primary"
                      style={{
                        width: `${Math.min(100, (Number(r.referred_spent ?? 0) / Math.max(1, Number(r.spend_threshold ?? threshold))) * 100)}%`,
                      }}
                    />
                  </div>
                  <span className="shrink-0 font-semibold text-muted-foreground">
                    {Number(r.referred_spent ?? 0)}/{Number(r.spend_threshold ?? threshold)}{" "}
                    {t("common.currency")}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

function StatBox({
  icon: Icon,
  value,
  label,
}: {
  icon: React.ElementType;
  value: number | string;
  label: string;
}) {
  return (
    <div className="rounded-xl bg-muted p-3 text-center">
      <Icon className="mx-auto h-4 w-4 text-muted-foreground" />
      <div className="mt-1 text-lg font-black">{value}</div>
      <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
        {label}
      </div>
    </div>
  );
}
