import { tool, jsonSchema } from "ai";
import { getTableRows } from "@/lib/app-db.server";
import {
  decryptApiKeyFromStorage,
  encryptApiKeyForStorage,
} from "@/lib/admin-session.server";

export interface McpDiscoveredTool {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
}

export interface McpServerRecord {
  id: string;
  name: string;
  slug: string;
  url: string;
  auth_header_name?: string | null;
  auth_token_encrypted?: string | null;
  auth_token_masked?: string | null;
  notes?: string | null;
  is_active: boolean;
  status: "connected" | "error" | "untested";
  discovered_tools: McpDiscoveredTool[];
  last_error?: string | null;
  last_latency_ms?: number | null;
  last_checked_at?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface SafeUrlValidation {
  ok: boolean;
  url?: string;
  error?: string;
}

function isBlockedHostname(hostname: string): boolean {
  const h = hostname.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!h) return true;
  if (
    h === "localhost" ||
    h === "0.0.0.0" ||
    h === "::1" ||
    h === "::" ||
    h.endsWith(".local") ||
    h.endsWith(".internal") ||
    h.endsWith(".localhost")
  ) {
    return true;
  }

  // IPv4 literal checks (loopback, RFC1918, CGNAT, link-local / cloud metadata)
  const ipv4 = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    const c = Number(ipv4[3]);
    const d = Number(ipv4[4]);
    if (a > 255 || b > 255 || c > 255 || d > 255) return true;
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }

  // IPv6 loopback / private / link-local / mapped IPv4
  if (h.includes(":")) {
    if (
      h === "::1" ||
      h === "::" ||
      h.startsWith("fe80:") ||
      h.startsWith("fc") ||
      h.startsWith("fd") ||
      h.startsWith("::ffff:")
    ) {
      return true;
    }
  }

  return false;
}

/**
 * SSRF-safe validation for Admin MCP server endpoints.
 * Only allows public HTTPS URLs with no embedded credentials or private/loopback hosts.
 */
export function validateSafeMcpUrl(rawUrl: string): SafeUrlValidation {
  const trimmed = String(rawUrl ?? "").trim();
  if (!trimmed) {
    return { ok: false, error: "MCP server URL is required." };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: "Invalid MCP server URL format." };
  }
  if (parsed.protocol !== "https:") {
    return { ok: false, error: "Only HTTPS MCP server URLs are allowed for security." };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: "Do not embed credentials inside the URL; use the Auth Token field." };
  }
  if (isBlockedHostname(parsed.hostname)) {
    return { ok: false, error: "Private, loopback, or internal network hosts are not allowed." };
  }
  return { ok: true, url: parsed.toString() };
}

export function slugifyMcpName(name: string): string {
  const s = String(name ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 24);
  return s || "mcp";
}

export function maskMcpSecret(secret?: string | null): string {
  const s = String(secret ?? "").trim();
  if (!s) return "";
  if (s.length <= 8) return "••••";
  return `${s.slice(0, 4)}••••${s.slice(-4)}`;
}

export function encryptMcpSecret(secret?: string | null): string | null {
  const s = String(secret ?? "").trim();
  if (!s) return null;
  return encryptApiKeyForStorage(s);
}

export function decryptMcpSecret(encrypted?: string | null): string | null {
  const s = String(encrypted ?? "").trim();
  if (!s) return null;
  if (s.startsWith("enc:v1:")) {
    return decryptApiKeyFromStorage(s);
  }
  return s;
}

function buildAuthHeaders(config: {
  authHeaderName?: string | null;
  authToken?: string | null;
  sessionId?: string | null;
}): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
    "User-Agent": "SMFTA-Admin-MCP/1.0",
  };
  if (config.sessionId) {
    headers["Mcp-Session-Id"] = config.sessionId;
  }
  const token = String(config.authToken ?? "").trim();
  if (token) {
    const headerName = String(config.authHeaderName || "Authorization").trim() || "Authorization";
    if (
      headerName.toLowerCase() === "authorization" &&
      !/^(bearer|basic|token)\s+/i.test(token)
    ) {
      headers[headerName] = `Bearer ${token}`;
    } else {
      headers[headerName] = token;
    }
  }
  return headers;
}

async function parseJsonOrSseResponse(res: Response): Promise<any> {
  const contentType = (res.headers.get("content-type") ?? "").toLowerCase();
  const text = await res.text();
  if (!text.trim()) return null;

  if (contentType.includes("text/event-stream") || text.includes("\ndata:")) {
    const dataLines = text
      .split(/\r?\n/)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim())
      .filter((line) => line && line !== "[DONE]");
    let lastParsed: any = null;
    for (const chunk of dataLines) {
      try {
        const obj = JSON.parse(chunk);
        if (obj && (obj.result !== undefined || obj.error !== undefined)) {
          lastParsed = obj;
        }
      } catch {
        // ignore non-JSON SSE event
      }
    }
    if (lastParsed) return lastParsed;
  }

  return JSON.parse(text);
}

async function sendMcpRpc(params: {
  url: string;
  authHeaderName?: string | null;
  authToken?: string | null;
  sessionId?: string | null;
  method: string;
  rpcParams?: Record<string, unknown>;
  id?: number | null;
  timeoutMs?: number;
}): Promise<{ ok: boolean; status: number; sessionId: string | null; payload: any; error?: string }> {
  const safe = validateSafeMcpUrl(params.url);
  if (!safe.ok || !safe.url) {
    return { ok: false, status: 400, sessionId: null, payload: null, error: safe.error };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), params.timeoutMs ?? 10_000);
  try {
    const body: Record<string, unknown> = {
      jsonrpc: "2.0",
      method: params.method,
      ...(params.rpcParams !== undefined ? { params: params.rpcParams } : {}),
    };
    if (params.id !== null) {
      body.id = params.id ?? 1;
    }
    const res = await fetch(safe.url, {
      method: "POST",
      headers: buildAuthHeaders({
        authHeaderName: params.authHeaderName,
        authToken: params.authToken,
        sessionId: params.sessionId,
      }),
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const sessionId = res.headers.get("mcp-session-id") || params.sessionId || null;
    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      return {
        ok: false,
        status: res.status,
        sessionId,
        payload: null,
        error: `HTTP ${res.status}${errBody ? `: ${errBody.slice(0, 180)}` : ""}`,
      };
    }
    const payload = await parseJsonOrSseResponse(res).catch(() => null);
    if (payload?.error) {
      return {
        ok: false,
        status: res.status,
        sessionId,
        payload,
        error: String(payload.error.message || JSON.stringify(payload.error)).slice(0, 220),
      };
    }
    return { ok: true, status: res.status, sessionId, payload };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      sessionId: params.sessionId ?? null,
      payload: null,
      error: err instanceof Error ? err.message : "MCP connection failed",
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Connects to a Streamable HTTP MCP server, initializes a session, and discovers
 * available tools via JSON-RPC 2.0 (`initialize` → `tools/list`).
 */
export async function discoverMcpServerTools(config: {
  url: string;
  authHeaderName?: string | null;
  authToken?: string | null;
}): Promise<{
  ok: boolean;
  tools: McpDiscoveredTool[];
  latencyMs: number;
  serverName?: string;
  error?: string;
}> {
  const started = Date.now();
  const initRes = await sendMcpRpc({
    url: config.url,
    authHeaderName: config.authHeaderName,
    authToken: config.authToken,
    method: "initialize",
    id: 1,
    rpcParams: {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "smfta-admin-ai", version: "1.0.0" },
    },
    timeoutMs: 10_000,
  });

  if (!initRes.ok) {
    return {
      ok: false,
      tools: [],
      latencyMs: Date.now() - started,
      error: initRes.error || "MCP initialize failed",
    };
  }

  // Best-effort initialized notification (some servers ignore or return 202/204)
  await sendMcpRpc({
    url: config.url,
    authHeaderName: config.authHeaderName,
    authToken: config.authToken,
    sessionId: initRes.sessionId,
    method: "notifications/initialized",
    id: null,
    timeoutMs: 5_000,
  }).catch(() => {});

  const listRes = await sendMcpRpc({
    url: config.url,
    authHeaderName: config.authHeaderName,
    authToken: config.authToken,
    sessionId: initRes.sessionId,
    method: "tools/list",
    id: 2,
    rpcParams: {},
    timeoutMs: 10_000,
  });

  if (!listRes.ok) {
    return {
      ok: false,
      tools: [],
      latencyMs: Date.now() - started,
      error: listRes.error || "MCP tools/list failed",
    };
  }

  const rawTools = Array.isArray(listRes.payload?.result?.tools)
    ? listRes.payload.result.tools
    : [];
  const tools: McpDiscoveredTool[] = rawTools
    .filter((t: any) => t && typeof t.name === "string" && t.name.trim())
    .slice(0, 40)
    .map((t: any) => ({
      name: String(t.name).trim(),
      description: typeof t.description === "string" ? t.description.slice(0, 300) : undefined,
      inputSchema:
        t.inputSchema && typeof t.inputSchema === "object"
          ? (t.inputSchema as Record<string, unknown>)
          : { type: "object", properties: {} },
    }));

  const serverName =
    typeof initRes.payload?.result?.serverInfo?.name === "string"
      ? initRes.payload.result.serverInfo.name
      : undefined;

  return {
    ok: true,
    tools,
    latencyMs: Date.now() - started,
    serverName,
  };
}

/**
 * Executes a single tool on a connected Admin MCP server via JSON-RPC 2.0 (`tools/call`).
 */
export async function callMcpServerTool(
  config: {
    url: string;
    authHeaderName?: string | null;
    authToken?: string | null;
  },
  toolName: string,
  args: Record<string, unknown>,
): Promise<{ success: boolean; data?: unknown; message: string }> {
  const initRes = await sendMcpRpc({
    url: config.url,
    authHeaderName: config.authHeaderName,
    authToken: config.authToken,
    method: "initialize",
    id: 1,
    rpcParams: {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "smfta-admin-ai", version: "1.0.0" },
    },
    timeoutMs: 8_000,
  });

  const callRes = await sendMcpRpc({
    url: config.url,
    authHeaderName: config.authHeaderName,
    authToken: config.authToken,
    sessionId: initRes.sessionId,
    method: "tools/call",
    id: 2,
    rpcParams: {
      name: toolName,
      arguments: args ?? {},
    },
    timeoutMs: 15_000,
  });

  if (!callRes.ok) {
    return {
      success: false,
      message: `MCP tool "${toolName}" failed: ${callRes.error || "Unknown error"}`,
    };
  }

  const result = callRes.payload?.result ?? callRes.payload;
  const serialized = typeof result === "string" ? result : JSON.stringify(result);
  const safeOutput =
    serialized.length > 8000 ? `${serialized.slice(0, 8000)}… (truncated)` : result;

  return {
    success: true,
    data: safeOutput,
    message: `MCP tool "${toolName}" executed successfully.`,
  };
}

function normalizeJsonSchema(raw?: Record<string, unknown>): Record<string, unknown> {
  if (!raw || typeof raw !== "object") {
    return { type: "object", properties: {}, additionalProperties: true };
  }
  return {
    type: "object",
    properties: {},
    ...raw,
  };
}

/**
 * Loads all active Admin MCP servers from the database and registers their
 * discovered tools as live AI SDK tools (strictly Admin-only; never called for Website AI).
 */
export function buildAdminMcpTools(): {
  tools: Record<string, any>;
  summaryLines: string[];
} {
  const tools: Record<string, any> = {};
  const summaryLines: string[] = [];

  try {
    const servers = (getTableRows("ai_mcp_servers") as McpServerRecord[]).filter(
      (s) => s && s.is_active !== false && s.url && Array.isArray(s.discovered_tools),
    );

    for (const server of servers) {
      const safe = validateSafeMcpUrl(server.url);
      if (!safe.ok || !safe.url) continue;
      const token = decryptMcpSecret(server.auth_token_encrypted);
      const serverSlug = slugifyMcpName(server.slug || server.name);
      const registeredNames: string[] = [];

      for (const spec of server.discovered_tools.slice(0, 20)) {
        const cleanTool = String(spec.name ?? "")
          .replace(/[^a-zA-Z0-9_-]+/g, "_")
          .slice(0, 32);
        if (!cleanTool) continue;
        const fullKey = `mcp_${serverSlug}_${cleanTool}`.slice(0, 60);
        if (tools[fullKey]) continue;

        registeredNames.push(fullKey);
        tools[fullKey] = tool({
          description: `[MCP: ${server.name}] ${spec.description || `Execute ${spec.name} on ${server.name}`}`,
          inputSchema: jsonSchema(normalizeJsonSchema(spec.inputSchema) as any),
          execute: async (args: Record<string, unknown>) =>
            callMcpServerTool(
              {
                url: safe.url!,
                authHeaderName: server.auth_header_name,
                authToken: token,
              },
              spec.name,
              args,
            ),
        });
      }

      if (registeredNames.length > 0) {
        summaryLines.push(
          `- ${server.name} (${registeredNames.length} tools): ${registeredNames.join(", ")}`,
        );
      }
    }
  } catch (err) {
    console.error("[mcp-client] buildAdminMcpTools error:", err);
  }

  return { tools, summaryLines };
}
