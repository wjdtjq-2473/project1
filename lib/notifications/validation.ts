import { z } from "zod";

/** Checkboxes send "on" when checked and nothing when not. */
const checkbox = z
  .string()
  .optional()
  .transform((v) => v === "on" || v === "true");

export const notificationSettingsSchema = z.object({
  emailEnabled: checkbox,
  notifyStockout: checkbox,
  notifyReorder: checkbox,
  notifySpike: checkbox,
  // Empty = use the account e-mail.
  recipientEmail: z
    .string()
    .trim()
    .toLowerCase()
    .max(254, "이메일이 너무 깁니다.")
    .default("")
    .refine((v) => v === "" || z.email().safeParse(v).success, "올바른 이메일 형식이 아닙니다."),
});

export type NotificationSettingsInput = z.infer<typeof notificationSettingsSchema>;
