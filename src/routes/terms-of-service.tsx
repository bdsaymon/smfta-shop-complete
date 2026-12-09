import { createFileRoute, Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { siteUrl } from "@/lib/site-url";

export const Route = createFileRoute("/terms-of-service")({
  head: () => ({
    meta: [
      { title: "Terms of Service — SMFTA SHOP" },
      {
        name: "description",
        content:
          "Terms for using SMFTA SHOP digital services, wallet payments, and order processing.",
      },
      { property: "og:title", content: "Terms of Service — SMFTA SHOP" },
      {
        property: "og:description",
        content: "Service rules for SMFTA SHOP customers and digital orders.",
      },
      { property: "og:type", content: "website" },
      { property: "og:url", content: siteUrl("/terms-of-service") },
      { name: "twitter:card", content: "summary" },
    ],
    links: [{ rel: "canonical", href: siteUrl("/terms-of-service") }],
  }),
  component: TermsPage,
});

function TermsPage() {
  const { i18n } = useTranslation();
  const ar = i18n.resolvedLanguage?.startsWith("ar") || i18n.language?.startsWith("ar");
  const sections = ar
    ? [
        [
          "استخدام الخدمة",
          "باستخدام SMFTA SHOP، توافق على تقديم معلومات صحيحة عند طلب الشحن أو خدمات السوشيال ميديا أو الاشتراكات.",
        ],
        [
          "تنفيذ الطلبات",
          "أوقات التسليم تقديرية وقد تختلف حسب نوع الخدمة والضغط على الموردين وحالة الحساب المستهدف.",
        ],
        [
          "الدفع",
          "يمكن الدفع من المحفظة أو الدفع الفوري عند توفره. يبدأ تنفيذ الطلب بعد تأكيد الدفع أو توفر الرصيد.",
        ],
        [
          "الاستخدام الممنوع",
          "لا يجوز استخدام الخدمة في الاحتيال أو الإساءة أو أي نشاط يخالف قوانين المنصة أو القوانين المحلية.",
        ],
      ]
    : [
        [
          "Using the service",
          "By using SMFTA SHOP, you agree to provide accurate information for top-ups, subscriptions, digital services, and related digital orders.",
        ],
        [
          "Order processing",
          "Delivery times are estimates and may vary based on service type, supplier load, and the status of the target account.",
        ],
        [
          "Payment",
          "You can pay with wallet balance or instant payment where available. Orders start after payment is confirmed or wallet balance is available.",
        ],
        [
          "Prohibited use",
          "Do not use the service for fraud, abuse, spam, or activity that violates platform rules or local laws.",
        ],
        [
          "Intellectual property & copyright",
          "All designs, source code, branding, content, database structure, and functional implementations of SMFTA SHOP are protected by copyright law. Unauthorized copying, cloning, redistribution, or commercial use is strictly prohibited and may result in legal action.",
        ],
      ];
  return (
    <PolicyLayout
      eyebrow={ar ? "القواعد" : "Rules"}
      title={ar ? "شروط الخدمة" : "Terms of Service"}
      intro={
        ar
          ? "هذه الشروط توضّح طريقة استخدام خدمات SMFTA SHOP."
          : "These terms explain how SMFTA SHOP services should be used."
      }
      sections={sections}
    />
  );
}

function PolicyLayout({
  eyebrow,
  title,
  intro,
  sections,
}: {
  eyebrow: string;
  title: string;
  intro: string;
  sections: string[][];
}) {
  return (
    <main className="bg-background">
      <section className="border-b bg-muted/40 px-4 py-10">
        <div className="container mx-auto max-w-3xl">
          <p className="text-sm font-semibold text-primary">{eyebrow}</p>
          <h1 className="mt-2 text-3xl font-extrabold tracking-normal md:text-4xl">{title}</h1>
          <p className="mt-3 text-muted-foreground">{intro}</p>
        </div>
      </section>
      <section className="container mx-auto max-w-3xl space-y-6 px-4 py-10">
        {sections.map(([heading, body]) => (
          <article key={heading} className="border-b pb-5 last:border-b-0">
            <h2 className="text-xl font-bold">{heading}</h2>
            <p className="mt-2 leading-7 text-muted-foreground">{body}</p>
          </article>
        ))}
        <div className="pt-2 text-sm text-muted-foreground">
          For full intellectual property details, read our{" "}
          <Link to="/copyright-policy" className="font-semibold text-primary underline underline-offset-4">
            Copyright &amp; Intellectual Property Policy
          </Link>
          .
        </div>
        <div className="pt-2 text-sm text-muted-foreground">
          For full intellectual property details, read our{" "}
          <Link to="/copyright-policy" className="font-semibold text-primary underline underline-offset-4">
            Copyright &amp; Intellectual Property Policy
          </Link>
          .
        </div>
      </section>
    </main>
  );
}
