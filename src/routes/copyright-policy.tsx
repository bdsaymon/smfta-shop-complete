import { createFileRoute, Link } from "@tanstack/react-router";
import { ShieldAlert, Scale, Copyright, Mail, FileCheck2 } from "lucide-react";
import { siteUrl } from "@/lib/site-url";

export const Route = createFileRoute("/copyright-policy")({
  head: () => ({
    meta: [
      { title: "Copyright & Intellectual Property Policy — SMFTA SHOP" },
      {
        name: "description",
        content:
          "Official Copyright & Intellectual Property Protection Policy for SMFTA SHOP. Unauthorized copying, cloning, reproduction, distribution, or commercial use is strictly prohibited.",
      },
      { property: "og:title", content: "Copyright & Intellectual Property Policy — SMFTA SHOP" },
      {
        property: "og:description",
        content:
          "All designs, source code, branding, content, database structures, and proprietary implementations of SMFTA SHOP are protected by applicable copyright and intellectual property laws.",
      },
      { property: "og:type", content: "website" },
      { property: "og:url", content: siteUrl("/copyright-policy") },
      { name: "twitter:card", content: "summary" },
    ],
    links: [{ rel: "canonical", href: siteUrl("/copyright-policy") }],
  }),
  component: CopyrightPolicyPage,
});

function CopyrightPolicyPage() {
  const year = new Date().getFullYear();

  const sections = [
    {
      heading: "1. মালিকানা ও সুরক্ষিত সম্পদ / Ownership & Protected Assets",
      body: "SMFTA SHOP ওয়েবসাইটের সম্পূর্ণ UI/UX ডিজাইন, লেআউট, ব্র্যান্ডিং, লোগো, সোর্স কোড (Frontend ও Backend), টেক্সট কনটেন্ট, গ্রাফিক্স, ডাটাবেস স্ট্রাকচার, এপিআই আর্কিটেকচার এবং নিজস্ব ফাংশনাল ইমপ্লিমেন্টেশন SMFTA SHOP-এর একচ্ছত্র মেধাস্বত্ব (Intellectual Property) ও কপিরাইট দ্বারা সুরক্ষিত। All website designs, layouts, branding, source code, content, database schemas, and proprietary functional implementations belong exclusively to SMFTA SHOP.",
    },
    {
      heading: "2. অননুমোদিত কপি, ক্লোন ও পুনরুৎপাদন নিষিদ্ধ / Prohibition of Unauthorized Copying & Cloning",
      body: "SMFTA SHOP-এর পূর্বলিখিত অনুমোদন ছাড়া এই ওয়েবসাইটের কোনো অংশ বা সম্পূর্ণ ওয়েবসাইট কপি (Copy), ক্লোন (Clone), মিরর (Mirror), স্ক্র্যাপ (Scrape), রিভার্স-ইঞ্জিনিয়ারিং, পুনরুৎপাদন (Reproduction), বিতরণ (Distribution), পুনঃপ্রকাশ বা বাণিজ্যিক ব্যবহার (Commercial Use) সম্পূর্ণরূপে নিষিদ্ধ। Automated or AI-assisted replication of SMFTA SHOP’s design, branding, code, or proprietary workflow without explicit written authorization is strictly prohibited.",
    },
    {
      heading: "3. ব্র্যান্ড ও ট্রেডমার্ক সুরক্ষা / Brand & Identity Protection",
      body: "“SMFTA SHOP” নাম, ব্র্যান্ড পরিচয়, ট্যাগলাইন এবং সংশ্লিষ্ট ভিজ্যুয়াল আইডেন্টিটি অনুমোদনহীনভাবে অন্য কোনো ওয়েবসাইট, অ্যাপ, সোশ্যাল মিডিয়া পেজ বা বিজ্ঞাপনে ব্যবহার করা যাবে না। বিভ্রান্তিকর ছদ্মবেশ (Impersonation) বা নকল সাইট তৈরি করা আইনত দণ্ডনীয় অপরাধ।",
    },
    {
      heading: "4. আইনি ব্যবস্থা গ্রহণের অধিকার / Reservation of Legal Rights",
      body: "কোনো ব্যক্তি, প্রতিষ্ঠান বা স্বয়ংক্রিয় সিস্টেম কর্তৃক SMFTA SHOP-এর মেধাস্বত্ব, কপিরাইট বা সোর্স কোড লঙ্ঘনের প্রমাণ পাওয়া গেলে প্রযোজ্য কপিরাইট আইন, সাইবার নিরাপত্তা আইন এবং আন্তর্জাতিক মেধাস্বত্ব (DMCA / Copyright Act) বিধিমালা অনুযায়ী দেওয়ানি ও ফৌজদারি আইনি ব্যবস্থা (DMCA Takedown, হোস্টিং সাসপেনশন, ক্ষতিপূরণ দাবি ও মামলা) গ্রহণের পূর্ণ অধিকার SMFTA SHOP সংরক্ষণ করে।",
    },
    {
      heading: "5. অনুমোদন ও যোগাযোগ / Licensing & Copyright Inquiries",
      body: "বৈধ অংশীদারিত্ব, লাইসেন্সিং অনুরোধ অথবা কপিরাইট লঙ্ঘনের রিপোর্ট জানাতে আমাদের অফিসিয়াল সাপোর্ট চ্যানেলের মাধ্যমে যোগাযোগ করুন। শুধুমাত্র SMFTA SHOP কর্তৃপক্ষের লিখিত অনুমতি ছাড়া কোনো ধরনের ব্যবহারের অনুমোদন বৈধ বলে গণ্য হবে না।",
    },
  ];

  return (
    <main className="bg-background">
      <section className="border-b bg-muted/40 px-4 py-10">
        <div className="container mx-auto max-w-3xl">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-[#4F46E5]/10 px-3 py-1 text-xs font-bold text-[#4F46E5]">
            <Copyright className="h-3.5 w-3.5" /> Intellectual Property Protection
          </div>
          <h1 className="mt-3 text-3xl font-extrabold tracking-tight md:text-4xl">
            Copyright &amp; Intellectual Property Policy
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground sm:text-base">
            © {year} <strong>SMFTA SHOP</strong>. All Rights Reserved. এই নীতিমালা SMFTA SHOP-এর
            ডিজাইন, সোর্স কোড, ব্র্যান্ডিং, কনটেন্ট, ডাটাবেস স্ট্রাকচার ও নিজস্ব সিস্টেমকে
            অননুমোদিত কপি ও ব্যবহার থেকে সুরক্ষিত রাখার আইনি শর্তাবলি নির্ধারণ করে।
          </p>
        </div>
      </section>

      <section className="container mx-auto max-w-3xl space-y-6 px-4 py-10">
        <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 text-sm text-amber-950">
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            <div>
              <p className="font-bold">আইনি সতর্কবার্তা / Legal Notice</p>
              <p className="mt-1 leading-relaxed text-amber-900">
                অনুমতি ছাড়া SMFTA SHOP-এর ওয়েবসাইট, ডিজাইন, কোড বা কনটেন্ট কপি, ক্লোন, ডিস্ট্রিবিউট
                অথবা বাণিজ্যিকভাবে ব্যবহার করা সম্পূর্ণ নিষিদ্ধ এবং এর বিরুদ্ধে প্রযোজ্য আইন অনুযায়ী
                আইনি ব্যবস্থা নেওয়া হতে পারে।
              </p>
            </div>
          </div>
        </div>

        {sections.map((section) => (
          <article key={section.heading} className="border-b pb-5 last:border-b-0">
            <h2 className="flex items-center gap-2 text-lg font-bold sm:text-xl">
              <Scale className="h-4 w-4 shrink-0 text-[#4F46E5]" />
              {section.heading}
            </h2>
            <p className="mt-2 text-sm leading-7 text-muted-foreground sm:text-[15px]">
              {section.body}
            </p>
          </article>
        ))}

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-muted/30 p-4 text-xs sm:text-sm">
          <div className="flex items-center gap-2 text-muted-foreground">
            <FileCheck2 className="h-4 w-4 text-[#4F46E5]" />
            <span>Last updated: {year} · SMFTA SHOP Legal &amp; Compliance</span>
          </div>
          <div className="flex items-center gap-3">
            <Link
              to="/terms-of-service"
              className="font-semibold text-[#4F46E5] underline-offset-4 hover:underline"
            >
              Terms of Service
            </Link>
            <Link
              to="/contact"
              className="inline-flex items-center gap-1 font-semibold text-[#4F46E5] underline-offset-4 hover:underline"
            >
              <Mail className="h-3.5 w-3.5" /> Contact Legal Support
            </Link>
          </div>
        </div>
      </section>
    </main>
  );
}
