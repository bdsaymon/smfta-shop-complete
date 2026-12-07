import { createFileRoute, Link } from "@tanstack/react-router";
import { Plug, TriangleAlert } from "lucide-react";
import { siteUrl } from "@/lib/site-url";

const TITLE = "Connect an AI assistant — MSFTA SHOP";
const DESC =
  "AI assistant connection (MCP) for MSFTA SHOP — current availability.";

/**
 * M-9 — এই পেজ আগে এমন /mcp এন্ডপয়েন্টের বিজ্ঞাপন দিত যা সার্ভারে নেই
 * (কোনো রুট/হ্যান্ডলার নেই)। এখন সৎভাবে জানায়: AI অ্যাসিস্ট্যান্ট
 * সংযোগ এখনো চালু হয়নি। এন্ডপয়েন্ট বাস্তবায়িত হলে এই পেজেই আসল
 * ঠিকানা ও ধাপ দেওয়া হবে — তার আগে কোনো কপি-করার URL দেখানো হয় না।
 */
export const Route = createFileRoute("/connect")({
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESC },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESC },
      { property: "og:type", content: "website" },
      { property: "og:url", content: siteUrl("/connect") },
      { name: "robots", content: "noindex, follow" },
      { name: "twitter:card", content: "summary" },
    ],
    links: [{ rel: "canonical", href: siteUrl("/connect") }],
  }),
  component: ConnectPage,
});

function ConnectPage() {
  return (
    <main className="container mx-auto max-w-3xl px-4 py-10">
      <div className="flex items-center gap-3">
        <Plug className="h-7 w-7 text-primary" />
        <h1 className="text-2xl font-bold sm:text-3xl">Connect an AI assistant</h1>
      </div>

      <div className="mt-6 flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4">
        <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
        <div>
          <p className="text-sm font-bold text-amber-900">
            AI অ্যাসিস্ট্যান্ট সংযোগ এখনো চালু হয়নি
          </p>
          <p className="mt-1 text-sm leading-relaxed text-amber-800">
            ChatGPT, Claude বা অন্য AI অ্যাসিস্ট্যান্ট থেকে MSFTA SHOP-এ সংযোগ
            দেওয়ার ব্যবস্থা (MCP সার্ভার) এখনো তৈরি হয়নি। তাই এখানে কোনো
            সার্ভার ঠিকানা বা সংযোগের ধাপ দেওয়া হয়নি — ভুল ঠিকানায় সংযোগ
            চেষ্টা করে সময় নষ্ট হবে না। সংযোগ চালু হলে এই পেজেই আসল ঠিকানা
            ও ধাপ পাবেন।
          </p>
        </div>
      </div>

      <p className="mt-6 text-sm leading-relaxed text-muted-foreground">
        আপাতত দোকানটি সরাসরি ব্যবহার করুন — প্রোডাক্ট দেখা, অর্ডার করা ও
        সাপোর্ট পাওয়া সব এই ওয়েবসাইটেই চলে। সাহায্য লাগলে সাপোর্ট পেজে
        জানান।
      </p>

      <div className="mt-6 flex flex-wrap gap-3">
        <Link
          to="/"
          className="inline-flex h-11 items-center rounded-xl bg-[#ED1C24] px-5 text-sm font-bold text-white hover:bg-red-700"
        >
          দোকান দেখুন
        </Link>
        <Link
          to="/support"
          className="inline-flex h-11 items-center rounded-xl border px-5 text-sm font-bold hover:bg-muted"
        >
          সাপোর্টে যোগাযোগ করুন
        </Link>
      </div>
    </main>
  );
}
