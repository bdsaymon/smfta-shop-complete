#!/usr/bin/env node
/**
 * Prepares the Nitro/Vite client output (.output/public) for Firebase Spark
 * static Hosting deployment to vigilant-star-gc70r.web.app by generating a
 * clean SPA index.html shell pointing to the built CSS & client entry bundles.
 */
import fs from "node:fs";
import path from "node:path";

const publicDir = path.resolve(process.cwd(), ".output", "public");
const assetsDir = path.join(publicDir, "assets");

if (!fs.existsSync(publicDir) || !fs.existsSync(assetsDir)) {
  console.error("[prepare-firebase-hosting] Missing .output/public/assets. Run `npm run build` first.");
  process.exit(1);
}

const files = fs.readdirSync(assetsDir);
const cssFile = files.find((f) => /^styles-.*\.css$/i.test(f)) || files.find((f) => f.endsWith(".css"));

let entryJs = files.find((f) => /^index-.*\.js$/i.test(f));
if (!entryJs) {
  for (const f of files) {
    if (!f.endsWith(".js")) continue;
    const sample = fs.readFileSync(path.join(assetsDir, f), "utf8");
    if (sample.includes("hydrateRoot") || sample.includes("StartClient")) {
      entryJs = f;
      break;
    }
  }
}

if (!entryJs) {
  console.error("[prepare-firebase-hosting] Could not locate client entry JS bundle in .output/public/assets.");
  process.exit(1);
}

const rawApiBase = (process.env.VITE_API_BASE_URL || "").trim().replace(/\/+$/, "");
let validatedApiBase = "";
if (rawApiBase) {
  try {
    const parsed = new URL(rawApiBase);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      validatedApiBase = `${parsed.protocol}//${parsed.host}`;
    }
  } catch {
    console.warn(`[prepare-firebase-hosting] Ignoring invalid VITE_API_BASE_URL: ${rawApiBase}`);
  }
}

const runtimeConfigScript = validatedApiBase
  ? `<script>window.__SMFTA_API_BASE_URL__ = ${JSON.stringify(validatedApiBase)};</script>`
  : "";

const html = `<!doctype html>
<html lang="en" dir="ltr">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>SMFTA SHOP – Instant Gaming Top-Up &amp; Gift Card Store</title>
    <meta name="description" content="SMFTA SHOP – The largest gaming top-up &amp; gift card store in Bangladesh. FF UID Top-Up, PUBG UC, Subscriptions, Gift Cards &amp; Special Offers." />
    <meta name="theme-color" content="#0f172a" />
    <link rel="icon" href="/favicon.ico" sizes="any" />
    <link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png" />
    <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />
    <link rel="manifest" href="/site.webmanifest" />
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@400;600;700&family=Inter:wght@400;600;800;900&display=swap" />
    ${cssFile ? `<link rel="stylesheet" href="/assets/${cssFile}" />` : ""}
    ${runtimeConfigScript}
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/assets/${entryJs}"></script>
  </body>
</html>
`;

const outPath = path.join(publicDir, "index.html");
fs.writeFileSync(outPath, html, "utf8");
console.log(
  `[prepare-firebase-hosting] Ready for Spark Hosting -> ${outPath} (entry: /assets/${entryJs}, css: ${cssFile ? `/assets/${cssFile}` : "none"}, apiBase: ${validatedApiBase || "same-origin (set VITE_API_BASE_URL for static Firebase Hosting)"})`,
);
