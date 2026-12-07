import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { siteUrl } from "@/lib/site-url";

export const Route = createFileRoute("/refund-policy")({
  head: () => ({
    meta: [
      { title: "Refund Policy — MSFTA SHOP" },
      {
        name: "description",
        content:
          "MSFTA SHOP refund rules for digital top-ups, subscriptions, digital services, and wallet payments.",
      },
      { property: "og:title", content: "Refund Policy — MSFTA SHOP" },
      {
        property: "og:description",
        content: "Refund rules for orders, wallet payments, and failed digital services.",
      },
      { property: "og:type", content: "website" },
      { property: "og:url", content: siteUrl("/refund-policy") },
      { name: "twitter:card", content: "summary" },
    ],
    links: [{ rel: "canonical", href: siteUrl("/refund-policy") }],
  }),
  component: RefundPolicyPage,
});

function RefundPolicyPage() {
  const { i18n } = useTranslation();
  const ar = i18n.resolvedLanguage?.startsWith("ar") || i18n.language?.startsWith("ar");
  const sections = ar
    ? [
        [
          "قبل بدء المعالجة",
          "يمكن طلب الإلغاء أو الاسترجاع إذا لم يبدأ تنفيذ الطلب بعد. بعد بدء التنفيذ، لا يمكن ضمان الاسترجاع لأن الخدمات رقمية وفورية.",
        ],
        [
          "معلومات خاطئة",
          "إذا أدخل العميل رابطًا أو اسم مستخدم أو رقم حساب غير صحيح، فلن يكون الطلب مؤهلًا للاسترجاع.",
        ],
        [
          "فشل الخدمة",
          "إذا فشل تنفيذ الخدمة من طرفنا، سنقوم بإعادة المحاولة أو إضافة المبلغ إلى محفظتك أو إصدار استرجاع مناسب.",
        ],
        [
          "مدفوعات المحفظة والدفع الفوري",
          "تتم مراجعة كل عملية دفع يدويًا. إذا لم يتم تأكيد الدفع، سيتم رفض الطلب بدون خصم رصيد إضافي.",
        ],
      ]
    : [
        [
          "Before processing starts",
          "You can request cancellation or refund if the order has not started processing. Once processing starts, refunds are not guaranteed because services are digital and time-sensitive.",
        ],
        [
          "Wrong information",
          "Orders placed with an incorrect link, username, ID, phone number, or account details are not eligible for refund.",
        ],
        [
          "Service failure",
          "If we cannot deliver a service from our side, we may retry the order, credit your wallet, or issue an appropriate refund.",
        ],
        [
          "Wallet and instant payments",
          "Every payment is manually verified. If payment cannot be confirmed, the request is rejected without adding extra wallet balance.",
        ],
      ];
  return (
    <PolicyLayout
      eyebrow={ar ? "السياسات" : "Policies"}
      title={ar ? "سياسة الاسترجاع" : "Refund Policy"}
      intro={
        ar
          ? "توضح هذه الصفحة متى يمكن استرجاع المبلغ وكيف تتم مراجعة طلبات الدفع."
          : "This page explains when refunds are available and how payment requests are reviewed."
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
      </section>
    </main>
  );
}
