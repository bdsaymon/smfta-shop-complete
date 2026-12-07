import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { siteUrl } from "@/lib/site-url";

export const Route = createFileRoute("/privacy-policy")({
  head: () => ({
    meta: [
      { title: "Privacy Policy — MSFTA SHOP" },
      {
        name: "description",
        content: "How MSFTA SHOP uses customer account, order, payment, and support information.",
      },
      { property: "og:title", content: "Privacy Policy — MSFTA SHOP" },
      {
        property: "og:description",
        content: "Customer privacy information for MSFTA SHOP digital services.",
      },
      { property: "og:type", content: "website" },
      { property: "og:url", content: siteUrl("/privacy-policy") },
      { name: "twitter:card", content: "summary" },
    ],
    links: [{ rel: "canonical", href: siteUrl("/privacy-policy") }],
  }),
  component: PrivacyPage,
});

function PrivacyPage() {
  const { i18n } = useTranslation();
  const ar = i18n.resolvedLanguage?.startsWith("ar") || i18n.language?.startsWith("ar");
  const sections = ar
    ? [
        [
          "البيانات التي نجمعها",
          "قد نجمع الاسم، البريد الإلكتروني، رقم الهاتف، تفاصيل الطلب، إثبات الدفع، ومعلومات الحساب المطلوبة لتنفيذ الخدمة.",
        ],
        [
          "كيف نستخدم البيانات",
          "نستخدم البيانات لإنشاء الحساب، تنفيذ الطلبات، التحقق من المدفوعات، تقديم الدعم، وتحسين الخدمة.",
        ],
        [
          "مشاركة البيانات",
          "لا نبيع بيانات العملاء. قد نشارك التفاصيل الضرورية فقط مع مزودي الخدمة لتنفيذ الطلب أو معالجة الدعم.",
        ],
        [
          "الحذف والدعم",
          "يمكنك التواصل مع الدعم لطلب مراجعة أو تحديث أو حذف معلومات حسابك عندما يكون ذلك ممكنًا.",
        ],
      ]
    : [
        [
          "Information we collect",
          "We may collect name, email, phone, order details, payment proof, and account information needed to deliver the selected service.",
        ],
        [
          "How we use information",
          "We use information to create accounts, process orders, verify payments, provide support, and improve the service.",
        ],
        [
          "Sharing",
          "We do not sell customer data. We may share only the required details with service providers to complete an order or support request.",
        ],
        [
          "Deletion and support",
          "You can contact support to request review, update, or deletion of account information where possible.",
        ],
      ];
  return (
    <PolicyLayout
      eyebrow={ar ? "الخصوصية" : "Privacy"}
      title={ar ? "سياسة الخصوصية" : "Privacy Policy"}
      intro={
        ar
          ? "توضح هذه الصفحة كيف يتم التعامل مع بيانات العملاء."
          : "This page explains how customer information is handled."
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
