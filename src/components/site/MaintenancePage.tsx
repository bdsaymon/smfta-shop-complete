import { useEffect, useState } from "react";
import { Wrench, Clock3 } from "lucide-react";

export type MaintenancePageProps = {
  imageUrl?: string | null;
  endsAt?: string | null;
  note?: string | null;
};

type Remaining = {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  totalMs: number;
};

function computeRemaining(endsAt: string | null | undefined, now: number): Remaining | null {
  if (!endsAt) return null;
  const target = Date.parse(endsAt);
  if (Number.isNaN(target)) return null;
  const totalMs = Math.max(0, target - now);
  const totalSeconds = Math.floor(totalMs / 1000);
  return {
    days: Math.floor(totalSeconds / 86400),
    hours: Math.floor((totalSeconds % 86400) / 3600),
    minutes: Math.floor((totalSeconds % 3600) / 60),
    seconds: totalSeconds % 60,
    totalMs,
  };
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function TimeTile({ value, label, labelBn }: { value: string; label: string; labelBn: string }) {
  return (
    <div className="flex min-w-[4.25rem] flex-col items-center rounded-2xl border border-white/10 bg-white/[0.06] px-2 py-3 shadow-[0_10px_24px_-8px_rgb(0_0_0/0.6)] backdrop-blur-sm">
      <span className="font-mono text-2xl font-black tabular-nums text-white sm:text-3xl">{value}</span>
      <span className="mt-1 text-[10px] font-semibold uppercase tracking-wider text-white/60">
        {label} · {labelBn}
      </span>
    </div>
  );
}

/**
 * v9 — Full-screen maintenance (System Update) page.
 *
 * Shown by the root gate instead of the whole storefront while
 * maintenance is ON (admin routes are never blocked). No header,
 * footer, navigation or order button exists here on purpose.
 *
 * The countdown ticks client-side every second. When it reaches
 * zero it shows the "almost done" state — the page does NOT unlock
 * itself; only the admin turning maintenance OFF restores the site.
 */
export function MaintenancePage({ imageUrl, endsAt, note }: MaintenancePageProps) {
  const [now, setNow] = useState(() => Date.now());
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    setImgFailed(false);
  }, [imageUrl]);

  const remaining = computeRemaining(endsAt, now);
  const finished = remaining !== null && remaining.totalMs <= 0;
  const showImage = !!imageUrl && !imgFailed;

  return (
    <div
      data-testid="maintenance-screen"
      className="relative flex min-h-screen w-full flex-col items-center justify-center overflow-hidden bg-[#17110f] px-4 py-10 text-white"
    >
      {/* v9 3D red ambience — glows, no navigation, no actions. */}
      <div
        aria-hidden
        className="pointer-events-none absolute -top-32 left-1/2 h-96 w-96 -translate-x-1/2 rounded-full bg-[#ED1C24]/30 blur-[100px]"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -bottom-40 -left-20 h-80 w-80 rounded-full bg-[#ED1C24]/20 blur-[90px]"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -bottom-24 -right-16 h-72 w-72 rounded-full bg-orange-500/15 blur-[80px]"
      />

      <div className="relative w-full max-w-xl text-center">
        <div className="mx-auto grid h-16 w-16 place-items-center rounded-3xl bg-gradient-to-br from-[#ED1C24] to-[#B91C1C] shadow-[0_16px_32px_-8px_rgb(237_28_36/0.6),inset_0_1px_0_rgb(255_255_255/25)]">
          <Wrench className="h-7 w-7 text-white" />
        </div>

        <p className="mt-5 text-xs font-bold uppercase tracking-[0.3em] text-[#ff6b6b]">
          SMFTA SHOP
        </p>
        <h1 className="mt-2 text-3xl font-black tracking-tight sm:text-4xl">
          সিস্টেম আপডেট চলছে
        </h1>
        <p className="mt-1 text-sm text-white/60">We&rsquo;re updating the shop — back very soon.</p>

        {showImage && (
          <div className="mt-6 overflow-hidden rounded-3xl border border-white/10 shadow-[0_24px_48px_-16px_rgb(0_0_0/0.7)]">
            <img
              data-testid="maintenance-screen-image"
              src={imageUrl as string}
              alt="System update notice"
              className="max-h-72 w-full object-cover"
              onError={() => setImgFailed(true)}
            />
          </div>
        )}

        {remaining !== null && !finished && (
          <div className="mt-7" role="timer" aria-live="off">
            <p className="flex items-center justify-center gap-1.5 text-xs font-semibold text-white/70">
              <Clock3 className="h-3.5 w-3.5 text-[#ff6b6b]" />
              আপডেট শেষ হতে আর বাকি · Time remaining
            </p>
            <div className="mt-3 flex items-stretch justify-center gap-2 sm:gap-3">
              <TimeTile value={pad(remaining.days)} label="Days" labelBn="দিন" />
              <TimeTile value={pad(remaining.hours)} label="Hours" labelBn="ঘণ্টা" />
              <TimeTile value={pad(remaining.minutes)} label="Mins" labelBn="মিনিট" />
              <TimeTile value={pad(remaining.seconds)} label="Secs" labelBn="সেকেন্ড" />
            </div>
          </div>
        )}

        {remaining !== null && finished && (
          <div
            className="mx-auto mt-7 max-w-md rounded-2xl border border-[#ED1C24]/40 bg-[#ED1C24]/10 px-4 py-3"
            role="status"
          >
            <p className="text-sm font-bold text-[#ffb4b4]">আপডেট প্রায় শেষ — আর একটু অপেক্ষা করুন</p>
            <p className="mt-0.5 text-xs text-white/60">
              Finishing up — the shop will reopen as soon as the admin turns maintenance off.
            </p>
          </div>
        )}

        {remaining === null && (
          <div className="mx-auto mt-7 max-w-md rounded-2xl border border-white/10 bg-white/[0.05] px-4 py-3" role="status">
            <p className="text-sm font-semibold text-white/80">শীঘ্রই ফিরে আসছি — একটু অপেক্ষা করুন</p>
            <p className="mt-0.5 text-xs text-white/50">We&rsquo;ll be back shortly.</p>
          </div>
        )}

        {note ? (
          <p className="mx-auto mt-6 max-w-md whitespace-pre-line text-sm leading-relaxed text-white/75">
            {note}
          </p>
        ) : null}

        <p className="mt-8 text-[11px] text-white/35">
          জরুরি প্রয়োজনে সাপোর্টের সাথে যোগাযোগ করুন · © {new Date().getFullYear()} SMFTA SHOP
        </p>
      </div>
    </div>
  );
}
