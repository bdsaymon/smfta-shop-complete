import { createFileRoute } from "@tanstack/react-router";
import { AdminResourcePage } from "@/components/dashboard/admin-resource-page";

export const Route = createFileRoute("/admin/content")({ component: ContentPage });
function ContentPage() {
  return <AdminResourcePage config={{
    table: "content_pages", bn: "কন্টেন্ট ম্যানেজার", en: "Content Manager",
    descriptionBn: "পেজ, FAQ, নীতিমালা ও ব্লগ ড্রাফট ও প্রকাশ করুন।", descriptionEn: "Draft and publish pages, FAQs, policies and blog posts.", searchKey: "title",
    fields: [
      { key: "title", label: "শিরোনাম / Title", required: true }, { key: "slug", label: "স্লাগ / Slug", required: true },
      { key: "summary", label: "সারাংশ / Summary", type: "textarea" },
      { key: "body", label: "মূল লেখা / Body", type: "textarea", required: true },
      { key: "content_type", label: "ধরন / Content type", type: "select", defaultValue: "page", options: ["page::Page", "faq::FAQ", "policy::Policy", "blog::Blog"] },
      { key: "status", label: "স্ট্যাটাস / Status", type: "select", defaultValue: "draft", options: ["draft::Draft", "published::Published", "archived::Archived"] },
    ],
    columns: [{ key: "title", label: "শিরোনাম / Title" }, { key: "slug", label: "স্লাগ / Slug" }, { key: "content_type", label: "ধরন / Type" }, { key: "status", label: "স্ট্যাটাস / Status", type: "status" }, { key: "updated_at", label: "আপডেট / Updated", type: "date" }],
  }} />;
}
