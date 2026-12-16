import { createFileRoute } from "@tanstack/react-router";
import {
  extractBearerFromRequest,
  getPublicInboundMcpStatus,
  handleAdminMcpRpcRequest,
  verifyInboundMcpBearerToken,
} from "@/lib/mcp-server.server";

const MAX_MCP_BODY_BYTES = 8 * 1024 * 1024;
const MCP_RATE_WINDOW_MS = 60_000;
const MCP_RATE_MAX = 120;
const mcpHits = new Map<string, number[]>();

function checkMcpRateLimit(request: Request): boolean {
  const ip =
    request.headers.get("cf-connecting-ip") ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "local";
  const now = Date.now();
  const list = (mcpHits.get(ip) ?? []).filter((t) => now - t < MCP_RATE_WINDOW_MS);
  if (list.length >= MCP_RATE_MAX) {
    mcpHits.set(ip, list);
    return false;
  }
  list.push(now);
  mcpHits.set(ip, list);
  return true;
}

function mcpJson(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export const Route = createFileRoute("/api/mcp")({
  server: {
    handlers: {
      GET: async () => {
        const status = getPublicInboundMcpStatus();
        return mcpJson({
          ok: true,
          name: "SMFTA SHOP Admin MCP Server",
          protocol: "Model Context Protocol (Streamable HTTP JSON-RPC 2.0)",
          protocolVersion: "2024-11-05",
          enabled: status.enabled,
          auth: "Authorization: Bearer <SMFTA_MCP_TOKEN>",
          toolsAvailable: status.tool_count,
        });
      },

      POST: async ({ request }) => {
        if (!checkMcpRateLimit(request)) {
          return mcpJson(
            {
              jsonrpc: "2.0",
              id: null,
              error: { code: -32000, message: "Rate limit exceeded. Try again shortly." },
            },
            429,
          );
        }

        const token = extractBearerFromRequest(request);
        const auth = verifyInboundMcpBearerToken(token);
        if (!auth.ok) {
          return mcpJson(
            {
              jsonrpc: "2.0",
              id: null,
              error: { code: -32001, message: auth.error ?? "Unauthorized" },
            },
            auth.status,
          );
        }

        let rawText: string;
        try {
          rawText = await request.text();
        } catch {
          return mcpJson(
            {
              jsonrpc: "2.0",
              id: null,
              error: { code: -32700, message: "Failed to read request body." },
            },
            400,
          );
        }

        if (Buffer.byteLength(rawText, "utf8") > MAX_MCP_BODY_BYTES) {
          return mcpJson(
            {
              jsonrpc: "2.0",
              id: null,
              error: { code: -32600, message: "Payload too large." },
            },
            413,
          );
        }

        let parsed: unknown;
        try {
          parsed = JSON.parse(rawText);
        } catch {
          return mcpJson(
            {
              jsonrpc: "2.0",
              id: null,
              error: { code: -32700, message: "Parse error: invalid JSON." },
            },
            400,
          );
        }

        const result = await handleAdminMcpRpcRequest(parsed);
        if (result.body === null) {
          return new Response(null, {
            status: result.status,
            headers: { "Cache-Control": "no-store" },
          });
        }
        return mcpJson(result.body, result.status);
      },
    },
  },
});
