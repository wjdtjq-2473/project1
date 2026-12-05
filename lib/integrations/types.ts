import type { BadgeTone } from "@/components/ui/badge";

export type IntegrationStatus = "disconnected" | "checking" | "connected" | "auth_error" | "api_error";

/** Non-secret integration fields (the only ones the browser role may read). */
export type Integration = {
  id: string;
  mode: "mock" | "live";
  status: IntegrationStatus;
  vendor_id: string | null;
  last_tested_at: string | null;
  last_error: string | null;
  last_synced_at: string | null;
};

export const INTEGRATION_COLUMNS = "id, mode, status, vendor_id, last_tested_at, last_error, last_synced_at";

export const INTEGRATION_STATUS: Record<IntegrationStatus, { label: string; tone: BadgeTone }> = {
  disconnected: { label: "연결 안 됨", tone: "gray" },
  checking: { label: "연결 확인 중", tone: "blue" },
  connected: { label: "연결 성공", tone: "green" },
  auth_error: { label: "인증 오류", tone: "red" },
  api_error: { label: "API 오류", tone: "amber" },
};

export type CoupangItem = {
  id: string;
  data_source: "mock" | "live";
  seller_product_id: string | null;
  vendor_item_id: string;
  item_name: string | null;
  option_name: string | null;
  last_seen_at: string | null;
  product_id: string | null;
  products: { id: string; name: string; sku: string; option_name: string | null } | null;
};

export type SyncLog = {
  id: string;
  job_type: "orders" | "products";
  trigger_source: "manual" | "schedule" | "retry";
  status: "running" | "success" | "failed";
  items_processed: number;
  error_message: string | null;
  started_at: string;
  finished_at: string | null;
};

export const SYNC_STATUS: Record<SyncLog["status"], { label: string; tone: BadgeTone }> = {
  running: { label: "진행 중", tone: "blue" },
  success: { label: "성공", tone: "green" },
  failed: { label: "실패", tone: "red" },
};
