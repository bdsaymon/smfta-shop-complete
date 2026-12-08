import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

export const getAdminSetupStatus = createServerFn({ method: "GET" }).handler(async () => {
  return { hasAdmin: true };
});

export const createFirstAdmin = createServerFn({ method: "POST" })
  .validator(
    z.object({
      email: z.string().trim().toLowerCase().email().max(320),
      password: z.string().min(8).max(128),
      name: z.string().trim().min(1).max(80).default("Admin"),
    }),
  )
  .handler(async () => {
    throw new Error("একজন অ্যাডমিন ইতিমধ্যে আছে — নতুন অ্যাডমিন বানাতে অ্যাডমিন লগইন করুন।");
  });
