import { createFileRoute } from "@tanstack/react-router";
import { LandingPage, landingHead } from "@/components/site/LandingPage";
import { LANDING_PAGES } from "@/lib/landing-pages";

const data = LANDING_PAGES.find((p) => p.path === "/pubg-uc-top-up")!;

export const Route = createFileRoute("/pubg-uc-top-up")({
  head: () => landingHead(data),
  component: () => <LandingPage data={data} />,
});