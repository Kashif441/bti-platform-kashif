// TypeScript mirrors of the backend Pydantic schemas (audit_schema.py, alert_schema.py).

export interface AuditLog {
  id: number;
  actor: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  detail: Record<string, unknown> | null;
  created_at: string;
}

export interface AuditLogPage {
  items: AuditLog[];
  total: number;
  page: number;
  page_size: number;
  pages: number;
}

export type AlertStatus = "unacknowledged" | "escalated" | "acknowledged";

export interface Alert {
  id: number;
  incident_case_id: number | null;
  risk_score_id: number;
  channel: string;
  sent_at: string;
  acknowledged_at: string | null;
  acknowledged_by: number | null;
  user_id: string;
  user_name: string | null;
  department: string | null;
  risk_percent: number;
  probability_p: number | null;
  severity: "critical" | "high" | "medium" | string;
  explanation: string | null;
  shap_values: Record<string, number> | null;
  acknowledgment_note: string | null;
  slack_sent_at: string | null;
  escalated_at: string | null;
  status: AlertStatus;
}

export interface AlertList {
  items: Alert[];
  total: number;
}
