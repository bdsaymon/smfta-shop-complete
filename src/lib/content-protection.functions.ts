import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { assertSuperAdmin, type AdminContext } from "@/lib/admin-guard.server";
import {
  productSave,
  entityId,
  archiveInput,
  restoreInput,
  revisionInput,
  revertInput,
  discountInput,
  domainInput,
  domainId,
  ENTITY_TABLE,
  ENTITY_COLUMNS,
  priceWithDiscount,
  type DiscountInput,
  type DomainInput,
} from "@/lib/content-protection.schema";

type Ctx = AdminContext;

async function admin() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

async function snapshotRevision(
  entity: "product" | "category" | "offer",
  id: string,
  action: "create" | "update" | "archive" | "restore" | "delete",
  changed: string[],
  row: unknown,
  ctx: Ctx,
) {
  try {
    const db = await admin();
    await db.from("content_revisions").insert({
      entity,
      entity_id: id,
      action,
      snapshot: (row ?? {}) as never,
      changed_fields: changed,
      actor_id: ctx.userId,
      actor_label: (ctx.claims?.email as string | undefined) ?? ctx.userId,
    } as never);
  } catch (e) {
    // History is a safety net — never block the actual edit because of it.
    console.error("[content-protection] revision write failed", e);
  }
}

/* ------------------------------------------------------------------ */
/* Products                                                            */
/* ------------------------------------------------------------------ */

export const saveProduct = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => productSave.parse(d))
  .handler(async ({ data, context }) => {
    const ctx = context as unknown as Ctx;
    await assertSuperAdmin(ctx);
    const db = await admin();

    const payload = {
      name: data.name.trim(),
      slug: data.slug?.trim() || null,
      category_id: data.category_id || null,
      price: data.price,
      stock: data.stock,
      discount_percent: data.discount_percent,
      status: data.status,
      image: data.image || null,
      description: data.description ?? null,
      rules: data.rules,
      packages: data.packages,
    };

    if (data.id) {
      const { data: before, error: readErr } = await db
        .from("products")
        .select("*")
        .eq("id", data.id)
        .maybeSingle();
      if (readErr) throw new Error(readErr.message);
      if (!before) throw new Error("Product not found");

      const { data: row, error } = await db
        .from("products")
        .update(payload as never)
        .eq("id", data.id)
        .select("*")
        .single();
      if (error) throw new Error(error.message);

      const changed = Object.keys(payload).filter(
        (k) => JSON.stringify((before as Record<string, unknown>)[k]) !== JSON.stringify((payload as Record<string, unknown>)[k]),
      );
      await snapshotRevision("product", data.id, "update", changed, row, ctx);
      return row;
    }

    const { data: row, error } = await db
      .from("products")
      .insert({ ...payload, stock: data.stock || 999 } as never)
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    await snapshotRevision("product", String(row.id), "create", ["*"], row, ctx);
    return row;
  });

/** Sets the admin-defined percentage discount for one product. */
export const setProductDiscount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => discountInput.parse(d))
  .handler(async ({ data, context }) => {
    const ctx = context as unknown as Ctx;
    await assertSuperAdmin(ctx);
    const db = await admin();

    const { data: before, error: readErr } = await db
      .from("products")
      .select("*")
      .eq("id", data.id)
      .maybeSingle();
    if (readErr) throw new Error(readErr.message);
    if (!before) throw new Error("Product not found");

    const { data: row, error } = await db
      .from("products")
      .update({ discount_percent: data.discount_percent } as never)
      .eq("id", data.id)
      .select("*")
      .single();
    if (error) throw new Error(error.message);

    await snapshotRevision(
      "product",
      data.id,
      "update",
      ["discount_percent"],
      row,
      ctx,
    );

    return {
      id: data.id,
      discount_percent: data.discount_percent,
      price: Number(row.price ?? 0),
      final_price: priceWithDiscount(Number(row.price ?? 0), data.discount_percent),
    };
  });

/* ------------------------------------------------------------------ */
/* Archive / restore / history — shared by products, categories, offers */
/* ------------------------------------------------------------------ */

export const archiveEntity = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => archiveInput.parse(d))
  .handler(async ({ data, context }) => {
    const ctx = context as unknown as Ctx;
    await assertSuperAdmin(ctx);
    const db = await admin();
    const table = ENTITY_TABLE[data.entity];

    const { data: row, error } = await db
      .from(table)
      .update({ deleted_at: new Date().toISOString(), deleted_by: ctx.userId } as never)
      .eq("id", data.id)
      .select("*")
      .single();
    if (error) throw new Error(error.message);

    await snapshotRevision(data.entity, data.id, "archive", ["deleted_at"], row, ctx);
    return row;
  });

export const restoreEntity = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => restoreInput.parse(d))
  .handler(async ({ data, context }) => {
    const ctx = context as unknown as Ctx;
    await assertSuperAdmin(ctx);
    const db = await admin();
    const table = ENTITY_TABLE[data.entity];

    const { data: row, error } = await db
      .from(table)
      .update({ deleted_at: null, deleted_by: null } as never)
      .eq("id", data.id)
      .select("*")
      .single();
    if (error) throw new Error(error.message);

    await snapshotRevision(data.entity, data.id, "restore", ["deleted_at"], row, ctx);
    return row;
  });

/** Real delete, only for things already archived. Deliberately hard to reach. */
export const purgeEntity = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => entityId.parse(d))
  .handler(async ({ data, context }) => {
    const ctx = context as unknown as Ctx;
    await assertSuperAdmin(ctx);
    const db = await admin();

    // A product that already has orders must never lose them. Orders keep
    // product_name / product_slug as text, so archive instead of purging.
    const { data: product } = await db
      .from("products")
      .select("slug")
      .eq("id", data.id)
      .maybeSingle();
    const slug = (product as Record<string, unknown> | null)?.slug;
    const { count: orderCount } = slug
      ? await db
          .from("orders")
          .select("id", { count: "exact", head: true })
          .eq("product_slug", String(slug))
      : { count: 0 };

    if ((orderCount ?? 0) > 0) {
      throw new Error(
        "This product has orders attached and cannot be permanently deleted. Archive it instead.",
      );
    }

    const { data: row, error } = await db
      .from("products")
      .delete()
      .eq("id", data.id)
      .select("*")
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) throw new Error("Not found or already deleted");

    await snapshotRevision("product", data.id, "delete", ["*"], row, ctx);
    return { ok: true };
  });

export const listRevisions = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => revisionInput.parse(d))
  .handler(async ({ data, context }) => {
    await assertSuperAdmin(context as unknown as Ctx);
    const db = await admin();
    const { data: rows, error } = await db
      .from("content_revisions")
      .select("id,action,changed_fields,actor_label,created_at")
      .eq("entity", data.entity)
      .eq("entity_id", data.entityId)
      .order("created_at", { ascending: false })
      .limit(data.limit);
    if (error) throw new Error(error.message);
    return rows ?? [];
  });

/** Restores one field set from an older revision snapshot. */
export const revertEntity = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => revertInput.parse(d))
  .handler(async ({ data, context }) => {
    const ctx = context as unknown as Ctx;
    await assertSuperAdmin(ctx);
    const db = await admin();
    const table = ENTITY_TABLE[data.entity];

    const { data: rev, error: revErr } = await db
      .from("content_revisions")
      .select("id,snapshot")
      .eq("id", data.revisionId)
      .maybeSingle();
    if (revErr) throw new Error(revErr.message);
    if (!rev) throw new Error("Revision not found");

    const snap = (rev as Record<string, unknown>).snapshot as Record<string, unknown>;
    const allowed = ENTITY_COLUMNS[data.entity];
    const patch: Record<string, unknown> = {};
    for (const col of allowed) {
      if (col in snap) patch[col] = snap[col];
    }
    if (!Object.keys(patch).length) throw new Error("Revision has nothing to restore");

    const { data: row, error } = await db
      .from(table)
      .update(patch as never)
      .eq("id", data.entityId)
      .select("*")
      .single();
    if (error) throw new Error(error.message);

    await snapshotRevision(
      data.entity,
      data.entityId,
      "update",
      Object.keys(patch),
      row,
      ctx,
    );
    return row;
  });

/* ------------------------------------------------------------------ */
/* Live domain                                                         */
/* ------------------------------------------------------------------ */

export const listDomains = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertSuperAdmin(context as unknown as Ctx);
    const db = await admin();
    const { data, error } = await db
      .from("site_domains")
      .select("*")
      .order("is_primary", { ascending: false })
      .order("host");
    if (error) throw new Error(error.message);
    return data ?? [];
  });

export const saveDomain = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => domainInput.parse(d))
  .handler(async ({ data, context }) => {
    await assertSuperAdmin(context as unknown as Ctx);
    const db = await admin();
    const host = data.host.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");

    const payload: Record<string, unknown> = {
      host,
      is_primary: data.is_primary,
      is_active: data.is_active,
      note: data.note ?? null,
    };

    if (data.id) {
      const { data: row, error } = await db
        .from("site_domains")
        .update(payload as never)
        .eq("id", data.id)
        .select("*")
        .single();
      if (error) throw new Error(error.message);
      return row;
    }

    const { data: row, error } = await db
      .from("site_domains")
      .insert(payload as never)
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return row;
  });

export const deleteDomain = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => domainId.parse(d))
  .handler(async ({ data, context }) => {
    await assertSuperAdmin(context as unknown as Ctx);
    const db = await admin();
    const { error } = await db.from("site_domains").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/**
 * Asks each configured domain whether the shop answers there.
 *
 * A domain is only "live" when the deployed site returns a real page.
 * A local dev server (localhost / 127.0.0.1 / 192.168.x) is reported
 * separately so the admin can tell the two apart at a glance.
 */
export const checkDomains = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertSuperAdmin(context as unknown as Ctx);
    const db = await admin();

    const { data: rows, error } = await db
      .from("site_domains")
      .select("*")
      .eq("is_active", true);
    if (error) throw new Error(error.message);

    const results = [];
    for (const row of (rows ?? []) as Record<string, unknown>[]) {
      const host = String(row.host ?? "");
      const local = /^(localhost|127\.0\.0\.1|0\.0\.0\.0|192\.168\.|10\.)/i.test(host);
      const url = local ? `http://${host}:8080/` : `https://${host}/`;
      const started = Date.now();
      let status = "unknown";
      let detail = "";
      try {
        const res = await fetch(url, {
          method: "GET",
          redirect: "follow",
          signal: AbortSignal.timeout(8000),
          headers: { "user-agent": "MSFTA-Admin-DomainCheck/1.0" },
        });
        const ms = Date.now() - started;
        if (res.ok) {
          status = "online";
          detail = `HTTP ${res.status} in ${ms}ms`;
        } else if (res.status >= 500) {
          status = "error";
          detail = `HTTP ${res.status}`;
        } else {
          status = "redirect";
          detail = `HTTP ${res.status} → ${res.url}`;
        }
      } catch (e) {
        status = "offline";
        detail = (e as Error)?.message?.slice(0, 160) ?? "unreachable";
      }

      await db
        .from("site_domains")
        .update({
          last_checked_at: new Date().toISOString(),
          last_status: status,
        } as never)
        .eq("id", String(row.id));

      results.push({
        id: String(row.id),
        host,
        is_primary: !!row.is_primary,
        isLocal: local,
        checkedUrl: url,
        status,
        detail,
      });
    }

    // Also report what the running server thinks it is.
    const envSite = process.env.VITE_SITE_URL || "";
    const requestHost =
      typeof process !== "undefined" ? (process.env.HOST ?? "") : "";

    return {
      checkedAt: new Date().toISOString(),
      domains: results,
      runtime: {
        envSiteUrl: envSite,
        requestHost,
        mode: "supabase",
      },
    };
  });