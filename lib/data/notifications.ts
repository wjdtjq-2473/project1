import "server-only";
import { DEFAULT_NOTIFICATION_SETTINGS, type NotificationSettings } from "@/lib/notifications/stock-alert";
import { createClient } from "@/lib/supabase/server";

export type EmailLog = {
  id: string;
  kind: "stock_alert" | "test" | "billing" | "sales_spike";
  mode: "mock" | "resend";
  to_email: string;
  subject: string;
  body_text: string;
  status: "pending" | "sent" | "failed" | "skipped";
  error_code: string | null;
  created_at: string;
};

/** The user's own settings (RLS), or the defaults when never saved. */
export async function getMyNotificationSettings(userId: string): Promise<NotificationSettings> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("notification_settings")
    .select("email_enabled, notify_stockout, notify_reorder, notify_spike, recipient_email")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new Error("NOTIFICATION_SETTINGS_LOAD_FAILED");
  return data ?? DEFAULT_NOTIFICATION_SETTINGS;
}

export async function listMyEmailLogs(userId: string, limit = 20): Promise<EmailLog[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("email_logs")
    .select("id, kind, mode, to_email, subject, body_text, status, error_code, created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error("EMAIL_LOGS_LOAD_FAILED");
  return (data ?? []) as EmailLog[];
}
