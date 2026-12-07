import { z } from "zod";

export const partnerInput = z.object({
  name: z.string().min(2).max(120),
  website_url: z.string().max(300).optional().nullable(),
  contact_email: z.string().max(200).optional().nullable(),
  webhook_url: z.string().max(300).optional().nullable(),
  is_enabled: z.boolean().default(true),
  can_read: z.boolean().default(true),
  can_write: z.boolean().default(true),
  scopes: z.array(z.string().max(40)).default(["products", "orders", "wallet"]),
  rate_limit_per_min: z.number().int().min(1).max(6000).default(60),
  subscription_plan: z.string().max(40).default("free"),
  subscription_expires_at: z.string().max(40).optional().nullable(),
  notes: z.string().max(1000).optional().nullable(),
  initial_balance: z.number().finite().min(0).max(1000000).default(0),
});

export const partnerPatch = partnerInput
  .omit({ initial_balance: true })
  .partial()
  .extend({ id: z.string().uuid() });
export const partnerId = z.object({ id: z.string().uuid() });
export const walletAdjust = z.object({
  id: z.string().uuid(),
  amount: z.number().finite(),
  note: z.string().max(300).optional(),
});
export const orderStatusNotice = z.object({
  orderId: z.string().uuid(),
  status: z.string().max(40),
});

export type PartnerInput = z.infer<typeof partnerInput>;