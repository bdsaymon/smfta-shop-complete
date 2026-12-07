import { createFileRoute } from "@tanstack/react-router";
import { LandingPage, landingHead } from "@/components/site/LandingPage";
import { LANDING_PAGES } from "@/lib/landing-pages";

const data = LANDING_PAGES.find((p) => p.path === "/free-fire-diamond-top-up")!;

export const Route = createFileRoute("/free-fire-diamond-top-up")({
  head: () => landingHead(data),
  component: () => <LandingPage data={data} />,
});