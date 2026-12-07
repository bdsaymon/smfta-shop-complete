import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { siteUrl } from "@/lib/site-url";

export function ContentPage({
  eyebrow,
  title,
  intro,
  children,
}: {
  eyebrow: string;
  title: string;
  intro?: string;
  children: ReactNode;
}) {
  return (
    <main className="bg-background">
      <section className="relative overflow-hidden bg-gradient-to-br from-[#ED1C24] via-[#DC2626] to-[#991B1B] px-4 py-10 text-white">
        <div
          aria-hidden
          className="pointer-events-none absolute -end-10 -top-10 h-40 w-40 rounded-full bg-white/10 blur-2xl"
        />
        <div className="container relative mx-auto max-w-3xl">
          <nav aria-label="Breadcrumb" className="text-xs text-red-100">
            <Link to="/" className="hover:underline">
              Home
            </Link>
            <span className="mx-1">/</span>
            <span className="text-white">{title}</span>
          </nav>
          <p className="mt-4 text-xs font-bold uppercase tracking-[0.16em] text-red-100">
            {eyebrow}
          </p>
          <h1 className="mt-1 text-3xl font-black tracking-tight md:text-4xl">{title}</h1>
          {intro && <p className="mt-3 max-w-2xl text-sm leading-relaxed text-red-50">{intro}</p>}
        </div>
      </section>
      <section className="container mx-auto max-w-3xl space-y-4 px-4 py-8">
        {children}
      </section>
    </main>
  );
}

export function Section({ heading, children }: { heading: string; children: ReactNode }) {
  return (
    <article className="rounded-2xl border border-border bg-card p-5 shadow-[0_1px_2px_rgb(15_23_42/0.04)]">
      <h2 className="text-lg font-bold tracking-tight">{heading}</h2>
      <div className="mt-2 space-y-2 leading-7 text-muted-foreground">{children}</div>
    </article>
  );
}

export function breadcrumbLd(name: string, path: string) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: siteUrl("/") },
      { "@type": "ListItem", position: 2, name, item: siteUrl(path) },
    ],
  };
}
