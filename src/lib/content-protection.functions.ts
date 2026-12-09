import { createServerFn } from "@tanstack/react-start";
import { requireAppAdminAuth } from "@/lib/app-auth-middleware";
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
} from "@/lib/content-protection.schema";

function adminActor(context: { userId: string; email: string }) {
  return { authenticated: true, isAdmin: true, userId: context.userId, email: context.email };
}

async function snapshotRevision(
  entity: "product" | "category" | "offer",
  id: string,
  action: "create" | "update" | "archive" | "restore" | "delete",
  changed: string[],
  row: unknown,
  context: { userId: string; email: string },
) {
  try {
    const { executeDbQuery } = await import("@/lib/app-db.server");
    executeDbQuery(
      {
        table: "content_revisions",
        action: "insert",
        payload: {
          entity,
          entity_id: id,
          action,
          snapshot: row ?? {},
          changed_fields: changed,
          actor_id: context.userId,
          actor_label: context.email || context.userId,
        },
      },
      adminActor(context),
    );
  } catch (e) {
    console.error("[content-protection] revision write failed", e);
  }
}

export const saveProduct = createServerFn({ method: "POST" })
  .middleware([requireAppAdminAuth])
  .validator((d: unknown) => productSave.parse(d))
  .handler(async ({ data, context }) => {
    const { executeDbQuery } = await import("@/lib/app-db.server");
    const actor = adminActor(context);

    let resolvedCategoryKey: string | null = null;
    if (data.category_id) {
      const catRes = executeDbQuery(
        {
          table: "categories",
          action: "select",
          columns: "id,slug,name",
          filters: [{ op: "eq", col: "id", val: data.category_id }],
          maybeSingle: true,
        },
        actor,
      );
      if (catRes.data?.slug) {
        resolvedCategoryKey = String(catRes.data.slug);
      }
    }

    if (data.id) {
      const beforeRes = executeDbQuery(
        {
          table: "products",
          action: "select",
          filters: [{ op: "eq", col: "id", val: data.id }],
          maybeSingle: true,
        },
        actor,
      );
      if (!beforeRes.data) throw new Error("Product not found");
      const prev = beforeRes.data as Record<string, any>;

      const updatePayload: Record<string, unknown> = {
        name: data.name.trim(),
        slug: data.slug?.trim() || prev.slug || null,
        category_id: data.category_id ?? prev.category_id ?? null,
        category_key: resolvedCategoryKey ?? prev.category_key ?? "other",
        price: data.price > 0 ? data.price : Number(prev.price ?? 0),
        stock: data.stock > 0 ? data.stock : Number(prev.stock ?? 999),
        discount_percent: data.discount_percent,
        status: data.status,
        image: data.image !== undefined ? (data.image || null) : (prev.image ?? null),
        video_url: data.video_url !== undefined ? (data.video_url || null) : (prev.video_url ?? null),
        external_url:
          data.external_url !== undefined ? (data.external_url || null) : (prev.external_url ?? null),
        description: data.description !== undefined ? data.description : (prev.description ?? null),
        rules: data.rules !== undefined ? data.rules : (prev.rules ?? []),
        packages: data.packages.length > 0 ? data.packages : (prev.packages ?? []),
      };

      const res = executeDbQuery(
        {
          table: "products",
          action: "update",
          payload: updatePayload,
          filters: [{ op: "eq", col: "id", val: data.id }],
          single: true,
        },
        actor,
      );
      if (res.error) throw new Error(res.error.message);

      const changed = Object.keys(updatePayload).filter(
        (k) => JSON.stringify(prev[k]) !== JSON.stringify(updatePayload[k]),
      );
      await snapshotRevision("product", data.id, "update", changed, res.data, context);
      return res.data;
    }

    const fallbackSlug =
      data.slug?.trim() ||
      data.name
        .toLowerCase()
        .trim()
        .replace(/\s+/g, "-")
        .replace(/[^\w-]/g, "")
        .slice(0, 60) ||
      `product-${Date.now()}`;

    const insertPayload = {
      name: data.name.trim(),
      slug: fallbackSlug,
      category_id: data.category_id || null,
      category_key: resolvedCategoryKey ?? "ff-top-up",
      price: data.price,
      stock: data.stock || 999,
      discount_percent: data.discount_percent,
      status: data.status,
      image: data.image || "/images/products/ff-diamond.webp",
      video_url: data.video_url || null,
      external_url: data.external_url || null,
      description: data.description ?? null,
      rules: data.rules ?? [],
      packages:
        data.packages.length > 0
          ? data.packages
          : [{ label: data.name.trim(), price: data.price || 100 }],
    };

    const res = executeDbQuery(
      {
        table: "products",
        action: "insert",
        payload: insertPayload,
        single: true,
      },
      actor,
    );
    if (res.error) throw new Error(res.error.message);
    await snapshotRevision("product", String(res.data.id), "create", ["*"], res.data, context);
    return res.data;
  });

export const setProductDiscount = createServerFn({ method: "POST" })
  .middleware([requireAppAdminAuth])
  .validator((d: unknown) => discountInput.parse(d))
  .handler(async ({ data, context }) => {
    const { executeDbQuery } = await import("@/lib/app-db.server");
    const actor = adminActor(context);

    const res = executeDbQuery(
      {
        table: "products",
        action: "update",
        payload: { discount_percent: data.discount_percent },
        filters: [{ op: "eq", col: "id", val: data.id }],
        single: true,
      },
      actor,
    );
    if (res.error) throw new Error(res.error.message);

    await snapshotRevision("product", data.id, "update", ["discount_percent"], res.data, context);
    return {
      id: data.id,
      discount_percent: data.discount_percent,
      price: Number(res.data?.price ?? 0),
      final_price: priceWithDiscount(Number(res.data?.price ?? 0), data.discount_percent),
    };
  });

export const archiveEntity = createServerFn({ method: "POST" })
  .middleware([requireAppAdminAuth])
  .validator((d: unknown) => archiveInput.parse(d))
  .handler(async ({ data, context }) => {
    const { executeDbQuery } = await import("@/lib/app-db.server");
    const table = ENTITY_TABLE[data.entity];
    const res = executeDbQuery(
      {
        table,
        action: "update",
        payload: { deleted_at: new Date().toISOString(), deleted_by: context.userId },
        filters: [{ op: "eq", col: "id", val: data.id }],
        single: true,
      },
      adminActor(context),
    );
    if (res.error) throw new Error(res.error.message);
    await snapshotRevision(data.entity, data.id, "archive", ["deleted_at"], res.data, context);
    return res.data;
  });

export const restoreEntity = createServerFn({ method: "POST" })
  .middleware([requireAppAdminAuth])
  .validator((d: unknown) => restoreInput.parse(d))
  .handler(async ({ data, context }) => {
    const { executeDbQuery } = await import("@/lib/app-db.server");
    const table = ENTITY_TABLE[data.entity];
    const res = executeDbQuery(
      {
        table,
        action: "update",
        payload: { deleted_at: null, deleted_by: null },
        filters: [{ op: "eq", col: "id", val: data.id }],
        single: true,
      },
      adminActor(context),
    );
    if (res.error) throw new Error(res.error.message);
    await snapshotRevision(data.entity, data.id, "restore", ["deleted_at"], res.data, context);
    return res.data;
  });

export const purgeEntity = createServerFn({ method: "POST" })
  .middleware([requireAppAdminAuth])
  .validator((d: unknown) => entityId.parse(d))
  .handler(async ({ data, context }) => {
    const { executeDbQuery } = await import("@/lib/app-db.server");
    const actor = adminActor(context);
    const prod = executeDbQuery(
      {
        table: "products",
        action: "select",
        filters: [{ op: "eq", col: "id", val: data.id }],
        maybeSingle: true,
      },
      actor,
    ).data;
    if (prod?.slug) {
      const ordCount = executeDbQuery(
        {
          table: "orders",
          action: "select",
          filters: [{ op: "eq", col: "product_slug", val: String(prod.slug) }],
          count: "exact",
          head: true,
        },
        actor,
      ).count;
      if ((ordCount ?? 0) > 0) {
        throw new Error(
          "This product has orders attached and cannot be permanently deleted. Archive it instead.",
        );
      }
    }
    const res = executeDbQuery(
      {
        table: "products",
        action: "delete",
        filters: [{ op: "eq", col: "id", val: data.id }],
      },
      actor,
    );
    if (res.error) throw new Error(res.error.message);
    await snapshotRevision("product", data.id, "delete", ["*"], prod ?? {}, context);
    return { ok: true };
  });

export const listRevisions = createServerFn({ method: "GET" })
  .middleware([requireAppAdminAuth])
  .validator((d: unknown) => revisionInput.parse(d))
  .handler(async ({ data, context }) => {
    const { executeDbQuery } = await import("@/lib/app-db.server");
    const res = executeDbQuery(
      {
        table: "content_revisions",
        action: "select",
        filters: [
          { op: "eq", col: "entity", val: data.entity },
          { op: "eq", col: "entity_id", val: data.entityId },
        ],
        orders: [{ col: "created_at", ascending: false }],
        limit: data.limit,
      },
      adminActor(context),
    );
    if (res.error) throw new Error(res.error.message);
    return res.data ?? [];
  });

export const revertEntity = createServerFn({ method: "POST" })
  .middleware([requireAppAdminAuth])
  .validator((d: unknown) => revertInput.parse(d))
  .handler(async ({ data, context }) => {
    const { executeDbQuery } = await import("@/lib/app-db.server");
    const actor = adminActor(context);
    const table = ENTITY_TABLE[data.entity];

    const revRes = executeDbQuery(
      {
        table: "content_revisions",
        action: "select",
        filters: [{ op: "eq", col: "id", val: data.revisionId }],
        maybeSingle: true,
      },
      actor,
    );
    if (!revRes.data) throw new Error("Revision not found");

    const snap = (revRes.data.snapshot ?? {}) as Record<string, unknown>;
    const allowed = ENTITY_COLUMNS[data.entity];
    const patch: Record<string, unknown> = {};
    for (const col of allowed) {
      if (col in snap) patch[col] = snap[col];
    }
    if (!Object.keys(patch).length) throw new Error("Revision has nothing to restore");

    const res = executeDbQuery(
      {
        table,
        action: "update",
        payload: patch,
        filters: [{ op: "eq", col: "id", val: data.entityId }],
        single: true,
      },
      actor,
    );
    if (res.error) throw new Error(res.error.message);
    await snapshotRevision(data.entity, data.entityId, "update", Object.keys(patch), res.data, context);
    return res.data;
  });

export const listDomains = createServerFn({ method: "GET" })
  .middleware([requireAppAdminAuth])
  .handler(async ({ context }) => {
    const { executeDbQuery } = await import("@/lib/app-db.server");
    const res = executeDbQuery(
      {
        table: "site_domains",
        action: "select",
        orders: [
          { col: "is_primary", ascending: false },
          { col: "host", ascending: true },
        ],
      },
      adminActor(context),
    );
    return res.data ?? [];
  });

export const saveDomain = createServerFn({ method: "POST" })
  .middleware([requireAppAdminAuth])
  .validator((d: unknown) => domainInput.parse(d))
  .handler(async ({ data, context }) => {
    const { executeDbQuery } = await import("@/lib/app-db.server");
    const actor = adminActor(context);
    const host = data.host.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
    const payload = {
      host,
      is_primary: data.is_primary,
      is_active: data.is_active,
      note: data.note ?? null,
    };
    if (data.id) {
      const res = executeDbQuery(
        {
          table: "site_domains",
          action: "update",
          payload,
          filters: [{ op: "eq", col: "id", val: data.id }],
          single: true,
        },
        actor,
      );
      if (res.error) throw new Error(res.error.message);
      return res.data;
    }
    const res = executeDbQuery(
      { table: "site_domains", action: "insert", payload, single: true },
      actor,
    );
    if (res.error) throw new Error(res.error.message);
    return res.data;
  });

export const deleteDomain = createServerFn({ method: "POST" })
  .middleware([requireAppAdminAuth])
  .validator((d: unknown) => domainId.parse(d))
  .handler(async ({ data, context }) => {
    const { executeDbQuery } = await import("@/lib/app-db.server");
    const res = executeDbQuery(
      {
        table: "site_domains",
        action: "delete",
        filters: [{ op: "eq", col: "id", val: data.id }],
      },
      adminActor(context),
    );
    if (res.error) throw new Error(res.error.message);
    return { ok: true };
  });

function isPrivateOrLocalHost(host: string): boolean {
  return /^(localhost|127\.|0\.0\.0\.0|169\.254\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[::1\])/i.test(
    host,
  );
}

export const checkDomains = createServerFn({ method: "GET" })
  .middleware([requireAppAdminAuth])
  .handler(async ({ context }) => {
    const { executeDbQuery } = await import("@/lib/app-db.server");
    const actor = adminActor(context);
    const rows =
      executeDbQuery(
        {
          table: "site_domains",
          action: "select",
          filters: [{ op: "eq", col: "is_active", val: true }],
        },
        actor,
      ).data ?? [];

    const results = [];
    for (const row of rows as Record<string, unknown>[]) {
      const host = String(row.host ?? "");
      const local = isPrivateOrLocalHost(host);
      let status = local ? "local" : "unknown";
      let detail = local ? "Private/local host skipped" : "";
      const url = `https://${host}/`;
      if (!local) {
        const started = Date.now();
        try {
          const res = await fetch(url, {
            method: "HEAD",
            redirect: "manual",
            signal: AbortSignal.timeout(5000),
          });
          const ms = Date.now() - started;
          status = res.ok ? "online" : res.status >= 500 ? "error" : "redirect";
          detail = `HTTP ${res.status} in ${ms}ms`;
        } catch (e) {
          status = "offline";
          detail = (e as Error)?.message?.slice(0, 120) ?? "unreachable";
        }
      }
      executeDbQuery(
        {
          table: "site_domains",
          action: "update",
          payload: { last_checked_at: new Date().toISOString(), last_status: status },
          filters: [{ op: "eq", col: "id", val: String(row.id) }],
        },
        actor,
      );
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

    return {
      checkedAt: new Date().toISOString(),
      domains: results,
      runtime: {
        envSiteUrl: process.env.VITE_SITE_URL || "",
        requestHost: process.env.HOST ?? "",
        mode: "jineshop-db",
      },
    };
  });