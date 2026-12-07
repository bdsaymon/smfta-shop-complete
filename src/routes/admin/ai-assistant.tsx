import { createFileRoute } from "@tanstack/react-router";
import { PageHeader, GlassCard } from "@/components/dashboard/ui";
import { AiChatPanel } from "@/components/dashboard/ai-chat-panel";

export const Route = createFileRoute("/admin/ai-assistant")({
  head: () => ({ meta: [{ title: "AI সহকারী / AI Assistant" }] }),
  component: AiAssistantPage,
});

function AiAssistantPage() {
  return (
    <>
      <PageHeader
        bn="AI সহকারী"
        en="AI Assistant"
        description="বাংলা বা English-এ বলুন — product, category, offer, settings সবই AI দিয়ে manage করুন।"
      />
      <GlassCard bn="চ্যাট" en="Chat">
        <AiChatPanel />
      </GlassCard>
    </>
  );
}
