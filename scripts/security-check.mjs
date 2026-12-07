import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
const root = process.cwd();
const failures = [];
for (const file of [".env", ".env.local", ".env.production", ".env.development"]) {
  if (existsSync(join(root, file))) failures.push(`Secret-bearing environment file included: ${file}`);
}
const roots = ["src", "scripts", "docs"];
const rootDocs = ["HANDOVER_BN.md", "README.md", "DEPLOY.md", "UPDATES_BN.md", "IMPROVEMENTS.md"];
const extensions = new Set([".ts", ".tsx", ".js", ".mjs", ".md", ".json", ".yml", ".yaml"]);
const patterns = [
  ["inline seed password", /SEED_(?:ADMIN|CUSTOMER)_PASSWORD\s*=\s*['"][^'"$][^'"]{7,}['"]/i],
  ["private key block", /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/],
  ["Telegram bot token", /\b\d{8,12}:[A-Za-z0-9_-]{30,}\b/],
  ["Supabase service-role assignment", /SUPABASE_SERVICE_ROLE_KEY\s*[:=]\s*['"](?!(?:YOUR_|<|\$\{))[^'"]{20,}['"]/i],
];
function walk(dir) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name), st = statSync(full);
    if (st.isDirectory()) walk(full);
    else if (extensions.has(full.slice(full.lastIndexOf(".")))) {
      const body = readFileSync(full, "utf8");
      for (const [label, regex] of patterns) if (regex.test(body)) failures.push(`${label} detected in ${relative(root, full)}`);
    }
  }
}
for (const dir of roots) if (existsSync(join(root, dir))) walk(join(root, dir));
for (const file of rootDocs) {
  const full = join(root, file);
  if (existsSync(full)) {
    const body = readFileSync(full, "utf8");
    for (const [label, regex] of patterns) if (regex.test(body)) failures.push(`${label} detected in ${file}`);
  }
}
if (failures.length) { console.error("SECURITY CHECK FAILED"); for (const item of failures) console.error(`- ${item}`); process.exit(1); }
console.log("Security check passed: no known secret-bearing files or credential patterns found.");
