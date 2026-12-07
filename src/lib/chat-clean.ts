/** Keeps assistant chat replies plain-language: no code blocks, diffs or SQL dumps. */
const FENCE = /```[\s\S]*?(?:```|$)/g;
const INLINE = /`([^`\n]{0,200})`/g;
const SQLISH =
  /^\s*(?:--|\/\/|\/\*|\*\s|<\/?[a-z][^>]*>|[+-]{3}\s)/i;
// SQL-looking statements only when they read like real code (terminated by ";").
const SQL_STMT =
  /^\s*(?:select|insert\s+into|update\s+|delete\s+from|create\s+(?:table|policy|function|index)|alter\s+table|drop\s+|grant\s+|begin|commit|with\s)[\s\S]*;\s*$/i;

export function cleanAssistantText(raw: string): string {
  if (!raw) return "";
  let out = raw.replace(FENCE, " ").replace(INLINE, "$1");
  out = out
    .split("\n")
    .filter((line) => {
      const l = line.trim();
      if (!l) return true;
      if (l.length > 8 && (SQLISH.test(l) || SQL_STMT.test(l))) return false;
      if (/^\{[\s\S]*\}$/.test(l) || /^\[[\s\S]*\]$/.test(l)) return false;
      return true;
    })
    .join("\n");
  return out.replace(/\n{3,}/g, "\n\n").trim();
}
