import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { attachAppAuth, requireAppAdminAuth } from "@/lib/app-auth-middleware";

const SaveInstructionInput = z.object({
  enabled: z.boolean(),
  protectedBrandNames: z.array(z.string().trim().min(1).max(80)).min(1).max(20),
  protectedDomains: z.array(z.string().trim().max(150)).max(30),
  instruction: z.string().trim().min(20).max(8000),
});

/** Admin-only: read the confidential internal AI copyright protection directive. */
export const getCopyrightInternalInstruction = createServerFn({ method: "GET" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .handler(async () => {
    const { getCopyrightInternalConfig } = await import("@/lib/copyright-ai-guard.server");
    return getCopyrightInternalConfig();
  });

/** Admin-only: update the confidential internal AI copyright protection directive. */
export const saveCopyrightInternalInstruction = createServerFn({ method: "POST" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .validator((input: unknown) => SaveInstructionInput.parse(input))
  .handler(async ({ data, context }) => {
    const { saveCopyrightInternalConfig } = await import("@/lib/copyright-ai-guard.server");
    return saveCopyrightInternalConfig(data, context.email);
  });

/** Admin-only: reset the confidential internal AI copyright protection directive to default. */
export const resetCopyrightInternalInstruction = createServerFn({ method: "POST" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .handler(async ({ context }) => {
    const { resetCopyrightInternalConfig } = await import("@/lib/copyright-ai-guard.server");
    return resetCopyrightInternalConfig(context.email);
  });
