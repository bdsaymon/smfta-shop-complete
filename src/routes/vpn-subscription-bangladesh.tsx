import { createFileRoute } from "@tanstack/react-router";
import { LandingPage, landingHead } from "@/components/site/LandingPage";
import { LANDING_PAGES } from "@/lib/landing-pages";

const data = LANDING_PAGES.find((p) => p.path === "/vpn-subscription-bangladesh")!;

export const Route = createFileRoute("/vpn-subscription-bangladesh")({
  head: () => landingHead(data),
  component: () => <LandingPage data={data} />,
});