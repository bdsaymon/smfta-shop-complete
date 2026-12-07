import { createFileRoute } from "@tanstack/react-router";
import { LandingPage, landingHead } from "@/components/site/LandingPage";
import { LANDING_PAGES } from "@/lib/landing-pages";

const data = LANDING_PAGES.find((p) => p.path === "/game-top-up-bd")!;

export const Route = createFileRoute("/game-top-up-bd")({
  head: () => landingHead(data),
  component: () => <LandingPage data={data} />,
});