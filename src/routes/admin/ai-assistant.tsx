import { createFileRoute } from "@tanstack/react-router";
import { AiChatPanel } from "@/components/dashboard/ai-chat-panel";

export const Route = createFileRoute("/admin/ai-assistant")({
  head: () => ({ meta: [{ title: "SMFTA AI Pro — Admin AI" }] }),
  component: AiAssistantPage,
});

function AiAssistantPage() {
  return (
    <div className="h-[calc(100vh-7.25rem)] min-h-[560px] w-full overflow-hidden rounded-2xl border border-white/[0.08] bg-[#191816] shadow-[0_24px_60px_rgba(0,0,0,0.28)]">
      <AiChatPanel />
    </div>
  );
}
