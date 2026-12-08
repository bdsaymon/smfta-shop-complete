import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const ssrDbSchema = z.object({
  op: z.enum(["query", "rpc"]),
  spec: z.any().optional(),
  fn: z.string().optional(),
  args: z.record(z.string(), z.unknown()).optional(),
});

export const ssrDbCall = createServerFn({ method: "POST" })
  .validator((input: unknown) => ssrDbSchema.parse(input))
  .handler(async ({ data }) => {
    const { executeDbQuery, executeDbRpc } = await import("@/lib/app-db.server");
    const actor = { authenticated: false, isAdmin: false, userId: null, email: null };
    if (data.op === "query" && data.spec) {
      return executeDbQuery(data.spec, actor);
    }
    if (data.op === "rpc" && data.fn) {
      return executeDbRpc(data.fn, data.args ?? {}, actor);
    }
    return { data: null, error: { message: "Invalid SSR DB call" }, count: null };
  });
