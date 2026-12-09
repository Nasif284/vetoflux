// A workspace with the caller's role in it (spec §3.7, Q25).
export interface WorkspaceResponse {
  // `ws_` + the dashed lowercase UUID.
  id: string;
  slug: string;
  name: string;
  status: string;
  time_zone: string;
  fail_mode_write_tools: string;
  fail_mode_read_tools: string;
  audit_retention_class: string;
  // A decimal string, because JSON numbers lose precision past 2^53; null means no daily cap.
  daily_budget_micros: string | null;
  restore_llm_replies: boolean;
  config_version: number;
  // ISO 8601 UTC.
  created_at: string;
  version: number;
  my_role: string;
}
