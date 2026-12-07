// v3 — টাকা যোগ করুন / Add Money
// (ক) পেমেন্ট মেথড ম্যানেজার: bKash/Nagad/Rocket/ব্যাংক/USDT — নাম,
//     নম্বর, টাইপ (Select), বিবরণ, চালু/বন্ধ (Switch)। ডেটা থাকে
//     payment_methods টেবিলে (মাইগ্রেশন 20261130000000)।
//     v9.1 (H-4) — sync on write: মেথড সেভ/আপডেট/টগল করার সময় একই
//     মেথড `payment_gateways` টেবিলেও লেখা হয়
//     (`src/lib/payment-method-sync.ts` — `syncMethodToGateway`)। কোনো
//     টেবিল মোছা হয়নি, কোনোটাকেই একমাত্র সত্যি বলা হয়নি। চেকআউট
//     আগের মতো `payment_gateways` পড়ে (`usePaymentGateways`), তাই
//     অ্যাডমিন নম্বর বদলালে গ্রাহক আর পুরনো নম্বরে টাকা পাঠাবে না।
//     সিঙ্ক ফেল করলে মূল সেভ ব্যর্থ হয় না — warning toast দেখানো হয়।
// (খ) ম্যানুয়াল টপ-আপ: অ্যাডমিন গ্রাহকের ওয়ালেটে ব্যালান্স দেয় —
//     ইউজার খুঁজে (নাম/ফোন/ইমেইল), পরিমাণ, মেথড (চালু মেথড থেকে
//     Select), নোট/TrxID। ক্রেডিট যায় আগের adjustAdminWalletBalance
//     সার্ভার ফাংশন দিয়ে (admin_adjust_wallet_balance RPC) —
//     ব্রাউজার থেকে সরাসরি ব্যালান্স লেখা হয় না। লোকাল মোডে গার্ড
//     করা সার্ভার ফাংশন চলে না, তাই সেখানে সত্যি এরর দেখানো হয়।
import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { Banknote, Pencil, Plus, Trash2, Wallet } from "lucide-react";
import { toast } from "sonner";
import {
  AButton,
  AConfirm,
  AField,
  AInput,
  AModal,
  APageHeader,
  APanel,
  ASearchSelect,
  ASelect,
  ASwitch,
  ATabs,
  ATabPanel,
  ATextarea,
  ABadge,
} from "@/components/admin/controls";
import { supabase } from "@/integrations/supabase/client";
import { useLang } from "@/lib/lang";
import { syncMethodToGateway, disableGatewayForMethod } from "@/lib/payment-method-sync";
import { adjustAdminWalletBalance } from "@/lib/wallet-admin.functions";

export const Route = createFileRoute("/admin/add-money")({
  head: () => ({ meta: [{ title: "টাকা যোগ করুন / Add Money" }] }),
  component: AddMoneyPage,
});

type Method = {
  id: string;
  name: string;
  account_number: string;
  account_type: string;
  description: string;
  is_active: boolean;
  created_at?: string;
};

type ProfileRow = {
  id: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  balance: number | null;
};

const ACCOUNT_TYPES = [
  { value: "Personal", label: "Personal" },
  { value: "Agent", label: "Agent" },
  { value: "Bank", label: "Bank" },
  { value: "Crypto", label: "Crypto" },
];

const METHOD_FORM_DEFAULT = {
  name: "",
  account_number: "",
  account_type: "Personal",
  description: "",
  is_active: true,
};

function AddMoneyPage() {
  const { t } = useLang();
  const [tab, setTab] = useState("methods");
  const [methods, setMethods] = useState<Method[]>([]);
  const [profiles, setProfiles] = useState<ProfileRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const [methodModal, setMethodModal] = useState<null | { editing: Method | null }>(null);
  const [methodForm, setMethodForm] = useState(METHOD_FORM_DEFAULT);
  const [deleteMethod, setDeleteMethod] = useState<Method | null>(null);
  const [busy, setBusy] = useState(false);

  const [userId, setUserId] = useState("");
  const [amount, setAmount] = useState("");
  const [methodId, setMethodId] = useState("");
  const [note, setNote] = useState("");
  const [confirmTopup, setConfirmTopup] = useState(false);
  const [topupBusy, setTopupBusy] = useState(false);
  const [topupErr, setTopupErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const [m, p] = await Promise.all([
        (supabase as any)
          .from("payment_methods")
          .select("id,name,account_number,account_type,description,is_active,created_at")
          .order("created_at", { ascending: true }),
        supabase
          .from("profiles")
          .select("id,name,email,phone,balance")
          .order("created_at", { ascending: false })
          .limit(100),
      ]);
      if (m.error) throw new Error(m.error.message);
      if (p.error) throw new Error(p.error.message);
      setMethods((m.data ?? []) as Method[]);
      setProfiles((p.data ?? []) as ProfileRow[]);
    } catch (e: any) {
      setErr(e?.message ?? "Load failed");
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const openAddMethod = () => {
    setMethodForm(METHOD_FORM_DEFAULT);
    setMethodModal({ editing: null });
  };
  const openEditMethod = (m: Method) => {
    setMethodForm({
      name: m.name,
      account_number: m.account_number ?? "",
      account_type: m.account_type || "Personal",
      description: m.description ?? "",
      is_active: !!m.is_active,
    });
    setMethodModal({ editing: m });
  };

  const saveMethod = async () => {
    if (!methodForm.name.trim()) {
      toast.error(t("মেথডের নাম লিখুন", "Enter the method name"));
      return;
    }
    setBusy(true);
    try {
      // v9.1 (H-4) — sync on write: payment_methods-এ লেখার পর একই
      // মেথড payment_gateways-এও লেখা হয়, যাতে চেকআউট নতুন নম্বর পায়।
      // এডিটে আগের নাম/নম্বরও পাঠানো হয় — নাম ও নম্বর দুটোই বদলালে
      // পুরনো গেটওয়ে রো মেলাতে এটাই লাগে।
      const methodForSync = {
        name: methodForm.name.trim(),
        account_number: methodForm.account_number.trim(),
        account_type: methodForm.account_type,
        description: methodForm.description.trim(),
        is_active: methodForm.is_active,
      };
      const previous = methodModal?.editing
        ? { name: methodModal.editing.name, account_number: methodModal.editing.account_number ?? "" }
        : undefined;
      if (methodModal?.editing) {
        const { error } = await (supabase as any)
          .from("payment_methods")
          .update({
            name: methodForm.name.trim(),
            account_number: methodForm.account_number.trim(),
            account_type: methodForm.account_type,
            description: methodForm.description.trim(),
            is_active: methodForm.is_active,
          })
          .eq("id", methodModal.editing.id);
        if (error) throw new Error(error.message);
      } else {
        const { error } = await (supabase as any).from("payment_methods").insert({
          id: crypto.randomUUID(),
          name: methodForm.name.trim(),
          account_number: methodForm.account_number.trim(),
          account_type: methodForm.account_type,
          description: methodForm.description.trim(),
          is_active: methodForm.is_active,
        });
        if (error) throw new Error(error.message);
      }
      let syncFailed = false;
      try {
        await syncMethodToGateway(supabase, methodForSync, previous);
      } catch (syncError: any) {
        // সিঙ্ক ফেল করলে মূল সেভ ব্যর্থ হয় না — কিন্তু অ্যাডমিনকে
        // জানতেই হবে যে চেকআউটে নতুন নম্বর যায়নি।
        syncFailed = true;
        console.error("[add-money] payment_gateways sync failed:", syncError);
      }
      if (syncFailed) {
        toast.warning(
          t(
            "মেথড সেভ হয়েছে, কিন্তু চেকআউটের গেটওয়ে সিঙ্ক হয়নি — Payments পেজ থেকে নম্বরটি মিলিয়ে নিন।",
            "Method saved, but the checkout gateway did not sync — check the number in the Payments page.",
          ),
        );
      } else {
        toast.success(t("মেথড সংরক্ষণ হয়েছে — চেকআউটের গেটওয়েতেও আপডেট হয়েছে", "Method saved — checkout gateway updated too"));
      }
      setMethodModal(null);
      await load();
    } catch (e: any) {
      toast.error(e?.message ?? t("সংরক্ষণ করা যায়নি", "Could not save"));
    }
    setBusy(false);
  };

  const toggleMethod = async (m: Method, next: boolean) => {
    try {
      const { error } = await (supabase as any)
        .from("payment_methods")
        .update({ is_active: next })
        .eq("id", m.id);
      if (error) throw new Error(error.message);
      setMethods((prev) => prev.map((x) => (x.id === m.id ? { ...x, is_active: next } : x)));
      // v9.1 (H-4) — চালু/বন্ধ বদলালেও গেটওয়ের status একই হতে হবে,
      // নইলে বন্ধ মেথড চেকআউটে দেখাবে (বা উল্টোটা)।
      try {
        await syncMethodToGateway(supabase, { ...m, is_active: next });
      } catch (syncError: any) {
        console.error("[add-money] payment_gateways sync failed:", syncError);
        toast.warning(
          t(
            "মেথডের অবস্থা সেভ হয়েছে, কিন্তু চেকআউটের গেটওয়ে সিঙ্ক হয়নি — Payments পেজ থেকে মিলিয়ে নিন।",
            "Method status saved, but the checkout gateway did not sync — check it in the Payments page.",
          ),
        );
      }
    } catch (e: any) {
      toast.error(e?.message ?? t("আপডেট করা যায়নি", "Could not update"));
    }
  };

  const removeMethod = async () => {
    if (!deleteMethod) return;
    setBusy(true);
    try {
      const { error } = await (supabase as any)
        .from("payment_methods")
        .delete()
        .eq("id", deleteMethod.id);
      if (error) throw new Error(error.message);
      // v9.3 — মেথড মুছলে মিলে যাওয়া গেটওয়ে রো মোছা হয় না, বন্ধ
      // করা হয় (status='inactive') — চেকআউটে আর দেখাবে না, কিন্তু
      // ডেটা ও আগের অর্ডারের রেফারেন্স থেকে যায়। ডিসেবল ফেল করলে
      // মূল মোছা ব্যর্থ হয় না — warning toast দেখানো হয়।
      let disableFailed = false;
      try {
        await disableGatewayForMethod(supabase, {
          name: deleteMethod.name,
          account_number: deleteMethod.account_number ?? "",
          account_type: deleteMethod.account_type,
          description: deleteMethod.description ?? "",
          is_active: false,
        });
      } catch (disableError: any) {
        disableFailed = true;
        console.error("[add-money] payment_gateways disable failed:", disableError);
      }
      if (disableFailed) {
        toast.warning(
          t(
            "মেথড মুছে ফেলা হয়েছে, কিন্তু চেকআউটের গেটওয়ে বন্ধ করা যায়নি — Payments পেজ থেকে গেটওয়েটি বন্ধ করুন।",
            "Method deleted, but the checkout gateway could not be disabled — disable it from the Payments page.",
          ),
        );
      } else {
        toast.success(t("মেথড মুছে ফেলা হয়েছে — চেকআউটের গেটওয়েটিও বন্ধ করা হয়েছে", "Method deleted — the checkout gateway was disabled too"));
      }
      setDeleteMethod(null);
      await load();
    } catch (e: any) {
      toast.error(e?.message ?? t("মোছা যায়নি", "Could not delete"));
    }
    setBusy(false);
  };

  const selectedUser = profiles.find((p) => p.id === userId);
  const selectedMethod = methods.find((m) => m.id === methodId);
  const amountNum = Number(amount);
  const amountValid = Number.isFinite(amountNum) && amountNum > 0 && amountNum <= 1_000_000;
  const currentBalance = Number(selectedUser?.balance ?? 0);

  const submitTopup = async () => {
    if (!selectedUser || !amountValid || !selectedMethod || !note.trim()) return;
    setTopupBusy(true);
    setTopupErr(null);
    try {
      const reason = `[${selectedMethod.name}] ${note.trim()}`.slice(0, 500);
      await adjustAdminWalletBalance({
        data: { userId: selectedUser.id, amount: amountNum, reason },
      });
      toast.success(
        t(
          `৳ ${amountNum.toFixed(2)} যোগ হয়েছে — নতুন ব্যালান্স ৳ ${(currentBalance + amountNum).toFixed(2)}`,
          `৳ ${amountNum.toFixed(2)} credited — new balance ৳ ${(currentBalance + amountNum).toFixed(2)}`,
        ),
      );
      setConfirmTopup(false);
      setUserId("");
      setAmount("");
      setMethodId("");
      setNote("");
      await load();
    } catch (e: any) {
      // লোকাল মোডে গার্ড করা সার্ভার ফাংশন চলে না — সত্যিটা দেখানো হয়।
      setTopupErr(
        e?.message ??
          t("টপ-আপ করা যায়নি", "Could not credit the wallet"),
      );
      setConfirmTopup(false);
    }
    setTopupBusy(false);
  };

  return (
    <>
      <APageHeader
        crumbs={[{ label: "অ্যাডমিন", to: "/admin" }, { label: "পেমেন্টস" }, { label: "টাকা যোগ করুন" }]}
        title={t("টাকা যোগ করুন", "Add Money")}
        description={t(
          "পেমেন্ট মেথড সাজান আর গ্রাহকের ওয়ালেটে ম্যানুয়ালি ব্যালান্স দিন।",
          "Manage payment methods and manually credit a customer's wallet.",
        )}
      />

      {err && (
        <div className="rounded-xl bg-red-500/10 px-4 py-3 text-sm font-medium text-red-700 dark:text-red-300">
          {err}
        </div>
      )}

      <ATabs
        value={tab}
        onChange={setTab}
        tabs={[
          { value: "methods", label: t("পেমেন্ট মেথড", "Payment Methods"), count: methods.length },
          { value: "topup", label: t("টাকা যোগ করুন", "Manual Top-up") },
        ]}
      >
        <ATabPanel value="methods">
          <APanel
            title={t("পেমেন্ট মেথড", "Payment Methods")}
            subtitle={t("গ্রাহক যেসব নম্বরে টাকা পাঠাবে — চালু মেথডগুলোই চেকআউটে দেখাবে", "Numbers customers send money to — only enabled methods show at checkout")}
            actions={
              <AButton onClick={openAddMethod} className="btn-3d-red">
                <Plus className="h-4 w-4" /> {t("মেথড যোগ করুন", "Add Method")}
              </AButton>
            }
          >
            {loading ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                {t("লোড হচ্ছে…", "Loading…")}
              </p>
            ) : methods.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                {t("এখনো কোনো মেথড নেই — প্রথম মেথডটি যোগ করুন।", "No methods yet — add the first one.")}
              </p>
            ) : (
              <div className="admin-stagger grid gap-3 md:grid-cols-2">
                {methods.map((m) => (
                  <div
                    key={m.id}
                    className="rounded-xl border border-border bg-background p-4"
                  >
                    <div className="flex items-start gap-3">
                      <span className="icon-tile-3d grid h-11 w-11 shrink-0 place-items-center rounded-xl">
                        <Banknote className="h-5 w-5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate text-[15px] font-bold">{m.name}</span>
                          <ABadge tone="info">{m.account_type}</ABadge>
                          <ABadge tone={m.is_active ? "success" : "neutral"} dot>
                            {m.is_active ? t("চালু", "On") : t("বন্ধ", "Off")}
                          </ABadge>
                        </div>
                        <div className="mt-1 font-mono text-sm font-semibold tabular-nums">
                          {m.account_number ? m.account_number : (
                            <span className="font-sans text-xs font-semibold text-amber-700 dark:text-amber-300">
                              {t("নম্বর বসানো হয়নি — এডিট করে নম্বর দিন", "No number set — edit to add the number")}
                            </span>
                          )}
                        </div>
                        {m.description && (
                          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                            {m.description}
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="mt-4 flex items-center gap-2 border-t border-border pt-3">
                      <ASwitch
                        checked={!!m.is_active}
                        onChange={(v) => void toggleMethod(m, v)}
                        label={m.is_active ? t("চালু আছে", "Enabled") : t("বন্ধ আছে", "Disabled")}
                      />
                      <span className="ml-auto flex gap-1.5">
                        <AButton variant="outline" size="sm" onClick={() => openEditMethod(m)}>
                          <Pencil className="h-3.5 w-3.5" /> {t("এডিট", "Edit")}
                        </AButton>
                        <AButton variant="ghost" size="sm" onClick={() => setDeleteMethod(m)}>
                          <Trash2 className="h-3.5 w-3.5 text-red-600" />
                        </AButton>
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </APanel>
        </ATabPanel>

        <ATabPanel value="topup">
          <div className="grid gap-4 lg:grid-cols-5">
            <APanel
              title={t("ম্যানুয়াল টপ-আপ", "Manual Top-up")}
              subtitle={t("গ্রাহকের ওয়ালেটে সরাসরি ব্যালান্স যোগ করুন", "Credit a customer's wallet directly")}
              className="lg:col-span-3"
            >
              <div className="space-y-4">
                <AField label={t("গ্রাহক", "Customer")} required hint={t("নাম, ফোন বা ইমেইল দিয়ে খুঁজুন", "Search by name, phone or email")}>
                  <ASearchSelect
                    value={userId}
                    onChange={setUserId}
                    placeholder={t("গ্রাহক খুঁজুন…", "Search customer…")}
                    options={profiles.map((p) => ({
                      value: p.id,
                      label: `${p.name || p.email || p.id.slice(0, 8)}`,
                      hint: `${p.phone ? p.phone + " · " : ""}${p.email ?? ""} · ৳ ${Number(p.balance ?? 0).toFixed(2)}`,
                    }))}
                  />
                </AField>
                <div className="grid gap-4 sm:grid-cols-2">
                  <AField label={t("পরিমাণ (৳)", "Amount (৳)")} required>
                    <AInput
                      type="number"
                      min={1}
                      max={1_000_000}
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      placeholder="500"
                    />
                  </AField>
                  <AField label={t("মেথড", "Method")} required hint={t("শুধু চালু মেথড দেখাচ্ছে", "Only enabled methods are listed")}>
                    <ASelect
                      value={methodId}
                      onChange={setMethodId}
                      placeholder={t("মেথড নির্বাচন করুন", "Select a method")}
                      options={methods
                        .filter((m) => m.is_active)
                        .map((m) => ({
                          value: m.id,
                          label: m.name,
                          hint: m.account_number || t("নম্বর বসানো হয়নি", "No number set"),
                        }))}
                    />
                  </AField>
                </div>
                <AField label={t("নোট / TrxID", "Note / TrxID")} required hint={t("যেমন: bKash TrxID ABC123 — ব্যালান্স হিস্ট্রিতে দেখাবে", "e.g. bKash TrxID ABC123 — shown in the balance history")}>
                  <ATextarea
                    rows={2}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="TrxID / কারণ লিখুন"
                  />
                </AField>
                {topupErr && (
                  <div className="rounded-xl bg-red-500/10 px-4 py-3 text-sm font-medium text-red-700 dark:text-red-300">
                    {topupErr}
                    <span className="mt-1 block text-xs font-normal opacity-80">
                      {t(
                        "লোকাল মোডে গার্ড করা সার্ভার ফাংশন চলে না — আসল Supabase-এ এই টপ-আপ কাজ করবে।",
                        "Guarded server functions do not run in local mode — this top-up will work on the real Supabase.",
                      )}
                    </span>
                  </div>
                )}
                <div className="flex justify-end">
                  <AButton
                    size="lg"
                    className="btn-3d-red"
                    disabled={!selectedUser || !amountValid || !selectedMethod || !note.trim()}
                    onClick={() => setConfirmTopup(true)}
                  >
                    <Wallet className="h-4 w-4" /> {t("ব্যালান্স যোগ করুন", "Credit Balance")}
                  </AButton>
                </div>
              </div>
            </APanel>

            <APanel
              title={t("সারাংশ", "Summary")}
              subtitle={t("জমা দেওয়ার আগে যাচাই করুন", "Check before submitting")}
              className="lg:col-span-2"
            >
              {selectedUser ? (
                <dl className="space-y-3 text-sm">
                  <div className="flex items-center justify-between gap-3 border-b border-border pb-3">
                    <dt className="text-muted-foreground">{t("গ্রাহক", "Customer")}</dt>
                    <dd className="text-right font-semibold">
                      {selectedUser.name || selectedUser.email || "—"}
                      <span className="block text-[11px] font-normal text-muted-foreground">
                        {selectedUser.phone ?? selectedUser.email ?? ""}
                      </span>
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-3 border-b border-border pb-3">
                    <dt className="text-muted-foreground">{t("বর্তমান ব্যালান্স", "Current balance")}</dt>
                    <dd className="font-semibold tabular-nums">৳ {currentBalance.toFixed(2)}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-3 border-b border-border pb-3">
                    <dt className="text-muted-foreground">{t("যোগ হবে", "To be added")}</dt>
                    <dd className="font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                      {amountValid ? `+ ৳ ${amountNum.toFixed(2)}` : "—"}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-muted-foreground">{t("নতুন ব্যালান্স", "New balance")}</dt>
                    <dd className="text-base font-bold tabular-nums">
                      ৳ {amountValid ? (currentBalance + amountNum).toFixed(2) : currentBalance.toFixed(2)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
                    <dt className="text-muted-foreground">{t("মেথড", "Method")}</dt>
                    <dd className="font-semibold">{selectedMethod?.name ?? "—"}</dd>
                  </div>
                </dl>
              ) : (
                <p className="py-6 text-center text-sm text-muted-foreground">
                  {t("প্রথমে একজন গ্রাহক নির্বাচন করুন।", "Select a customer first.")}
                </p>
              )}
            </APanel>
          </div>
        </ATabPanel>
      </ATabs>

      {/* মেথড যোগ/এডিট মোডাল */}
      <AModal
        open={methodModal !== null}
        onClose={() => setMethodModal(null)}
        title={methodModal?.editing ? t("মেথড এডিট করুন", "Edit Method") : t("নতুন পেমেন্ট মেথড", "New Payment Method")}
        description={t("গ্রাহক এই নম্বরে টাকা পাঠাবে। নম্বর ভুল হলে পেমেন্ট মিলবে না।", "Customers will send money to this number. A wrong number means payments will not match.")}
        footer={
          <>
            <AButton variant="ghost" onClick={() => setMethodModal(null)}>
              {t("বাতিল", "Cancel")}
            </AButton>
            <AButton onClick={() => void saveMethod()} disabled={busy} className="btn-3d-red">
              {busy ? t("সেভ হচ্ছে…", "Saving…") : t("সেভ করুন", "Save")}
            </AButton>
          </>
        }
      >
        <div className="space-y-4">
          <AField label={t("মেথডের নাম", "Method Name")} required>
            <AInput
              value={methodForm.name}
              onChange={(e) => setMethodForm((f) => ({ ...f, name: e.target.value }))}
              placeholder="bKash"
            />
          </AField>
          <div className="grid gap-4 sm:grid-cols-2">
            <AField label={t("অ্যাকাউন্ট নম্বর", "Account Number")} required hint={t("যে নম্বরে টাকা আসবে", "The number money is sent to")}>
              <AInput
                value={methodForm.account_number}
                onChange={(e) => setMethodForm((f) => ({ ...f, account_number: e.target.value }))}
                placeholder="01XXXXXXXXX"
              />
            </AField>
            <AField label={t("অ্যাকাউন্ট টাইপ", "Account Type")} required>
              <ASelect
                value={methodForm.account_type}
                onChange={(v) => setMethodForm((f) => ({ ...f, account_type: v }))}
                options={ACCOUNT_TYPES}
              />
            </AField>
          </div>
          <AField label={t("বিবরণ / নির্দেশনা", "Description / Instructions")} hint={t("গ্রাহককে কী করতে হবে — যেমন: Send Money করুন, TrxID সংরক্ষণ করুন", "What the customer should do — e.g. Send Money, save the TrxID")}>
            <ATextarea
              rows={3}
              value={methodForm.description}
              onChange={(e) => setMethodForm((f) => ({ ...f, description: e.target.value }))}
              placeholder="Send Money করুন, TrxID সংরক্ষণ করুন"
            />
          </AField>
          <div className="rounded-xl border border-border bg-muted/40 px-4 py-3">
            <ASwitch
              checked={methodForm.is_active}
              onChange={(v) => setMethodForm((f) => ({ ...f, is_active: v }))}
              label={t("মেথড চালু", "Method enabled")}
              hint={t("বন্ধ থাকলে গ্রাহক এই মেথড দেখতে পাবে না", "Disabled methods are hidden from customers")}
            />
          </div>
        </div>
      </AModal>

      <AConfirm
        open={deleteMethod !== null}
        onClose={() => setDeleteMethod(null)}
        onConfirm={() => void removeMethod()}
        title={t("মেথড মুছে ফেলবেন?", "Delete this method?")}
        message={
          deleteMethod ? (
            <>
              <span className="font-semibold">{deleteMethod.name}</span>
              {deleteMethod.account_number ? ` · ${deleteMethod.account_number}` : ""} —{" "}
              {t("এই মেথডটি আর দেখাবে না। চেকআউটের মিলে যাওয়া গেটওয়েটিও বন্ধ হয়ে যাবে (মোছা হবে না — ডেটা থাকবে)। আগের পেমেন্ট রেকর্ডে এর প্রভাব পড়বে না।", "It will no longer be shown. The matching checkout gateway will also be disabled (not deleted — its data stays). Past payment records are not affected.")}
            </>
          ) : (
            ""
          )
        }
        confirmLabel={t("মুছে ফেলুন", "Delete")}
        danger
        busy={busy}
      />

      <AConfirm
        open={confirmTopup}
        onClose={() => setConfirmTopup(false)}
        onConfirm={() => void submitTopup()}
        title={t("ব্যালান্স যোগ নিশ্চিত করুন", "Confirm credit")}
        message={
          selectedUser && amountValid ? (
            <>
              <span className="font-semibold">{selectedUser.name || selectedUser.email}</span>
              {t(" এর ওয়ালেটে ", " will receive ")}
              <span className="font-bold text-emerald-600">৳ {amountNum.toFixed(2)}</span>
              {selectedMethod ? ` (${selectedMethod.name})` : ""} —{" "}
              {t("নতুন ব্যালান্স হবে", "new balance will be")}{" "}
              <span className="font-bold">৳ {(currentBalance + amountNum).toFixed(2)}</span>।
            </>
          ) : (
            ""
          )
        }
        confirmLabel={t("নিশ্চিত — যোগ করুন", "Confirm — Credit")}
        busy={topupBusy}
      />
    </>
  );
}
