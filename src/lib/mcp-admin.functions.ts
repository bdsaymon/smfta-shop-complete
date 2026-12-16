import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { attachAppAuth, requireAppAdminAuth } from "@/lib/app-auth-middleware";

export type PublicMcpServerRow = {
  id: string;
  name: string;
  slug: string;
  url: string;
  auth_header_name: string;
  auth_token_masked: string;
  has_token: boolean;
  notes: string;
  is_active: boolean;
  status: "connected" | "error" | "untested";
  discovered_tools: Array<{ name: string; description?: string }>;
  last_error: string | null;
  last_latency_ms: number | null;
  last_checked_at: string | null;
  created_at: string;
  updated_at: string;
};

function toPublicMcpRow(row: any): PublicMcpServerRow {
  const tools = Array.isArray(row?.discovered_tools)
    ? row.discovered_tools.map((t: any) => ({
        name: String(t?.name ?? ""),
        description: t?.description ? String(t.description) : undefined,
      }))
    : [];
  return {
    id: String(row.id),
    name: String(row.name ?? "MCP Server"),
    slug: String(row.slug ?? "mcp"),
    url: String(row.url ?? ""),
    auth_header_name: String(row.auth_header_name || "Authorization"),
    auth_token_masked: String(row.auth_token_masked || ""),
    has_token: Boolean(row.auth_token_encrypted),
    notes: String(row.notes ?? ""),
    is_active: row.is_active !== false,
    status:
      row.status === "connected" || row.status === "error" ? row.status : "untested",
    discovered_tools: tools,
    last_error: row.last_error ? String(row.last_error) : null,
    last_latency_ms: typeof row.last_latency_ms === "number" ? row.last_latency_ms : null,
    last_checked_at: row.last_checked_at ? String(row.last_checked_at) : null,
    created_at: String(row.created_at ?? new Date().toISOString()),
    updated_at: String(row.updated_at ?? new Date().toISOString()),
  };
}

export const listMcpServers = createServerFn({ method: "GET" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .handler(async (): Promise<PublicMcpServerRow[]> => {
    const { getTableRows } = await import("@/lib/app-db.server");
    const rows = getTableRows("ai_mcp_servers");
    return rows
      .slice()
      .sort((a, b) =>
        String(b.updated_at || b.created_at || "").localeCompare(
          String(a.updated_at || a.created_at || ""),
        ),
      )
      .map(toPublicMcpRow);
  });

export const saveMcpServer = createServerFn({ method: "POST" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .inputValidator(
    z.object({
      id: z.string().optional(),
      name: z.string().trim().min(1).max(80),
      url: z.string().trim().min(8).max(500),
      auth_header_name: z.string().trim().max(60).optional(),
      auth_token: z.string().trim().max(500).optional(),
      notes: z.string().trim().max(300).optional(),
      is_active: z.boolean().optional(),
      auto_discover: z.boolean().optional(),
    }),
  )
  .handler(async ({ data }) => {
    const { randomUUID } = await import("node:crypto");
    const { getTableRows, saveStoreNow } = await import("@/lib/app-db.server");
    const {
      validateSafeMcpUrl,
      slugifyMcpName,
      encryptMcpSecret,
      decryptMcpSecret,
      maskMcpSecret,
      discoverMcpServerTools,
    } = await import("@/lib/mcp-client.server");

    const safe = validateSafeMcpUrl(data.url);
    if (!safe.ok || !safe.url) {
      return { ok: false as const, error: safe.error || "Invalid MCP URL." };
    }

    const rows = getTableRows("ai_mcp_servers");
    const now = new Date().toISOString();
    const existing = data.id ? rows.find((r) => r.id === data.id) : null;

    const cleanToken = (data.auth_token ?? "").trim();
    const encryptedToken = cleanToken
      ? encryptMcpSecret(cleanToken)
      : (existing?.auth_token_encrypted ?? null);
    const maskedToken = cleanToken
      ? maskMcpSecret(cleanToken)
      : (existing?.auth_token_masked ?? "");
    const headerName = (data.auth_header_name || existing?.auth_header_name || "Authorization").trim();

    let status: "connected" | "error" | "untested" = existing?.status || "untested";
    let discoveredTools = Array.isArray(existing?.discovered_tools) ? existing.discovered_tools : [];
    let lastError: string | null = existing?.last_error ?? null;
    let lastLatencyMs: number | null = existing?.last_latency_ms ?? null;
    let lastCheckedAt: string | null = existing?.last_checked_at ?? null;

    if (data.auto_discover !== false) {
      const tokenForTest = cleanToken || decryptMcpSecret(encryptedToken);
      const discovery = await discoverMcpServerTools({
        url: safe.url,
        authHeaderName: headerName,
        authToken: tokenForTest,
      });
      lastCheckedAt = now;
      lastLatencyMs = discovery.latencyMs;
      if (discovery.ok) {
        status = "connected";
        discoveredTools = discovery.tools;
        lastError = null;
      } else {
        status = "error";
        lastError = discovery.error || "Connection failed";
      }
    }

    if (existing) {
      Object.assign(existing, {
        name: data.name,
        slug: slugifyMcpName(data.name),
        url: safe.url,
        auth_header_name: headerName,
        auth_token_encrypted: encryptedToken,
        auth_token_masked: maskedToken,
        notes: data.notes ?? existing.notes ?? "",
        is_active: data.is_active ?? existing.is_active ?? true,
        status,
        discovered_tools: discoveredTools,
        last_error: lastError,
        last_latency_ms: lastLatencyMs,
        last_checked_at: lastCheckedAt,
        updated_at: now,
      });
      saveStoreNow();
      return { ok: true as const, server: toPublicMcpRow(existing) };
    }

    const created = {
      id: `mcp-${randomUUID().slice(0, 10)}`,
      name: data.name,
      slug: slugifyMcpName(data.name),
      url: safe.url,
      auth_header_name: headerName,
      auth_token_encrypted: encryptedToken,
      auth_token_masked: maskedToken,
      notes: data.notes ?? "",
      is_active: data.is_active ?? true,
      status,
      discovered_tools: discoveredTools,
      last_error: lastError,
      last_latency_ms: lastLatencyMs,
      last_checked_at: lastCheckedAt,
      created_at: now,
      updated_at: now,
    };
    rows.unshift(created);
    saveStoreNow();
    return { ok: true as const, server: toPublicMcpRow(created) };
  });

export const testAndDiscoverMcpServer = createServerFn({ method: "POST" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .inputValidator(z.object({ id: z.string().min(1) }))
  .handler(async ({ data }) => {
    const { getTableRows, saveStoreNow } = await import("@/lib/app-db.server");
    const { decryptMcpSecret, discoverMcpServerTools } = await import("@/lib/mcp-client.server");

    const rows = getTableRows("ai_mcp_servers");
    const target = rows.find((r) => r.id === data.id);
    if (!target) {
      return { ok: false as const, error: "MCP server not found." };
    }

    const token = decryptMcpSecret(target.auth_token_encrypted);
    const discovery = await discoverMcpServerTools({
      url: String(target.url || ""),
      authHeaderName: target.auth_header_name,
      authToken: token,
    });
    const now = new Date().toISOString();
    target.last_checked_at = now;
    target.last_latency_ms = discovery.latencyMs;
    target.updated_at = now;

    if (discovery.ok) {
      target.status = "connected";
      target.discovered_tools = discovery.tools;
      target.last_error = null;
    } else {
      target.status = "error";
      target.last_error = discovery.error || "Discovery failed";
    }
    saveStoreNow();
    return {
      ok: discovery.ok,
      server: toPublicMcpRow(target),
      error: discovery.error ?? null,
    };
  });

export const toggleMcpServer = createServerFn({ method: "POST" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .inputValidator(z.object({ id: z.string().min(1), is_active: z.boolean() }))
  .handler(async ({ data }) => {
    const { getTableRows, saveStoreNow } = await import("@/lib/app-db.server");
    const rows = getTableRows("ai_mcp_servers");
    const target = rows.find((r) => r.id === data.id);
    if (!target) return { ok: false as const, error: "MCP server not found." };
    target.is_active = data.is_active;
    target.updated_at = new Date().toISOString();
    saveStoreNow();
    return { ok: true as const, server: toPublicMcpRow(target) };
  });

export const deleteMcpServer = createServerFn({ method: "POST" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .inputValidator(z.object({ id: z.string().min(1) }))
  .handler(async ({ data }) => {
    const { getTableRows, saveStoreNow } = await import("@/lib/app-db.server");
    const rows = getTableRows("ai_mcp_servers");
    const idx = rows.findIndex((r) => r.id === data.id);
    if (idx < 0) return { ok: false as const, error: "MCP server not found." };
    rows.splice(idx, 1);
    saveStoreNow();
    return { ok: true as const, id: data.id };
  });

export type PublicInboundMcpStatusRow = {
  enabled: boolean;
  has_token: boolean;
  token_prefix: string | null;
  created_at: string | null;
  last_used_at: string | null;
  request_count: number;
  tool_count: number;
};

export const getInboundMcpServerStatus = createServerFn({ method: "GET" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .handler(async (): Promise<PublicInboundMcpStatusRow> => {
    const { getPublicInboundMcpStatus } = await import("@/lib/mcp-server.server");
    return getPublicInboundMcpStatus();
  });

export const generateInboundMcpServerToken = createServerFn({ method: "POST" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .handler(async () => {
    const { generateInboundMcpToken } = await import("@/lib/mcp-server.server");
    const result = await generateInboundMcpToken();
    return { ok: true as const, token: result.token, status: result.status };
  });

export const toggleInboundMcpServer = createServerFn({ method: "POST" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .inputValidator(z.object({ enabled: z.boolean() }))
  .handler(async ({ data }) => {
    const { setInboundMcpEnabled } = await import("@/lib/mcp-server.server");
    const status = await setInboundMcpEnabled(data.enabled);
    return { ok: true as const, status };
  });

export const revokeInboundMcpServerToken = createServerFn({ method: "POST" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .handler(async () => {
    const { revokeInboundMcpToken } = await import("@/lib/mcp-server.server");
    const status = await revokeInboundMcpToken();
    return { ok: true as const, status };
  });

