/**
 * SMFTA SHOP — Firebase User & Admin Seed Script
 *
 * Usage:
 *   npx --yes tsx scripts/seed-users.ts
 */
import { adminMutateDb } from "../src/lib/app-db.server";

async function seedFirebaseUsers() {
  const now = new Date().toISOString();

  const seedAccounts = [
    {
      id: "00000000-0000-4000-8000-000000000001",
      email: "bdsaymon2645@gmail.com",
      name: "SMFTA Primary Admin",
      isAdmin: true,
    },
    {
      id: "00000000-0000-4000-8000-000000000002",
      email: "msftashop@gmail.com",
      name: "SMFTA Operations Admin",
      isAdmin: true,
    },
    {
      id: "00000000-0000-4000-8000-000000000099",
      email: "customer@smfta.shop",
      name: "Verified Demo Customer",
      isAdmin: false,
    },
  ];

  adminMutateDb((tables) => {
    const profiles = tables.profiles ?? (tables.profiles = []);
    const adminAccess = tables.admin_access ?? (tables.admin_access = []);
    const userRoles = tables.user_roles ?? (tables.user_roles = []);

    for (const acc of seedAccounts) {
      if (!profiles.some((p) => String(p.email ?? "").toLowerCase() === acc.email.toLowerCase())) {
        profiles.push({
          id: acc.id,
          user_id: acc.id,
          email: acc.email,
          name: acc.name,
          full_name: acc.name,
          role: acc.isAdmin ? "admin" : "customer",
          status: "active",
          created_at: now,
          updated_at: now,
        });
      }
      if (acc.isAdmin) {
        if (!adminAccess.some((a) => String(a.email ?? "").toLowerCase() === acc.email.toLowerCase())) {
          adminAccess.push({
            id: `admin-${acc.id.slice(-4)}`,
            user_id: acc.id,
            email: acc.email,
            role: "super_admin",
            is_active: true,
            note: "Seeded SMFTA SHOP administrator",
            created_at: now,
          });
        }
        if (!userRoles.some((r) => r.user_id === acc.id && r.role === "admin")) {
          userRoles.push({
            id: `role-${acc.id.slice(-4)}`,
            user_id: acc.id,
            role: "admin",
            created_at: now,
          });
        }
      }
      console.log(`[seed-users] Verified ${acc.email} (${acc.isAdmin ? "admin" : "customer"})`);
    }
  });
}

seedFirebaseUsers().catch((err) => {
  console.error("[seed-users] Error:", err);
  process.exit(1);
});
