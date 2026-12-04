# BTI Platform - Entity Relationship Diagram

Companion diagram to `DATABASE_DESIGN.md`. Rendered in Mermaid `erDiagram` syntax -
most Markdown viewers (including GitHub) render this directly; if your viewer doesn't
support Mermaid, read it as a plain relationship list below the diagram.

---

## 1. Diagram

```mermaid
erDiagram
    DEPARTMENTS ||--o{ USERS : "has many"
    USERS ||--o{ RAW_EVENTS : "generates"
    USERS ||--o{ NORMALIZED_EVENTS : "generates"
    USERS ||--o{ USER_BASELINES : "has"
    USERS ||--o{ ANOMALY_SCORES : "scored in"
    USERS ||--o{ RISK_SCORES : "scored in"
    USERS ||--o{ ALERTS : "receives"
    USERS ||--o{ INCIDENT_CASES : "subject of"
    USERS ||--o{ INCIDENT_CASES : "assigned as analyst"
    USERS ||--o{ AUDIT_LOGS : "actor in"
    USERS ||--o{ AUDIT_LOGS : "target of"
    USERS ||--o{ STORAGE_ENTRIES : "owns"
    USERS ||--o{ ANALYST_FEEDBACK : "submits"
    USERS ||--o{ AGENT_TOKENS : "owns"
    DEPARTMENTS ||--o{ ASSET_REGISTRY : "contains"
    ALERTS ||--o{ ALERT_CHANNEL_LOGS : "dispatched via"
    RAW_EVENTS ||--o| ANOMALY_SCORES : "produces"
    NORMALIZED_EVENTS ||--o| EVENT_EXPLANATIONS : "explained by"
    RISK_SCORES ||--o| EVENT_EXPLANATIONS : "explained by"
    STORAGE_ENTRIES ||--o{ STORAGE_BACKUP_LOGS : "backed up as"
    ASSET_REGISTRY ||--o{ RISK_SCORES : "informs Signal D for"

    DEPARTMENTS {
        int id PK
        string name
        int hod_id FK
    }
    USERS {
        int id PK
        string email
        string role
        int department_id FK
        string hashed_password
        bool is_active
        bool is_suspended
        string account_status
        bool totp_enabled
        datetime last_heartbeat
    }
    RAW_EVENTS {
        int id PK
        int user_id FK
        datetime timestamp
        int login_count
        int after_hours_logins
    }
    NORMALIZED_EVENTS {
        int id PK
        int user_id FK
        datetime timestamp
        string event_type
        string source
        jsonb detail
    }
    USER_BASELINES {
        int id PK
        int user_id FK
        string metric
        float mean
        float std
        datetime computed_at
    }
    ANOMALY_SCORES {
        int id PK
        int user_id FK
        int event_id FK
        float xgb_score
        float lstm_score
        float fused_score
        float if_score
    }
    RISK_SCORES {
        int id PK
        int user_id FK
        float signal_a
        float signal_b
        float signal_c
        float signal_d
        float composite
        string band
        bool is_synthetic
    }
    EVENT_EXPLANATIONS {
        int id PK
        int event_id FK
        jsonb shap_values
        jsonb top_features
        string model_type
    }
    ALERTS {
        int id PK
        int user_id FK
        string risk_band
        string message
        string ack_status
        datetime created_at
    }
    ALERT_CHANNEL_LOGS {
        int id PK
        int alert_id FK
        string channel
        string status
        datetime sent_at
    }
    INCIDENT_CASES {
        int id PK
        int user_id FK
        int analyst_id FK
        string severity
        string status
        string mitre_ttps
        datetime created_at
    }
    AUDIT_LOGS {
        int id PK
        string action
        int actor_id FK
        int target_id FK
        jsonb detail
        datetime timestamp
    }
    ASSET_REGISTRY {
        int id PK
        string asset_name
        string tier
        int department_id FK
        string description
    }
    CONNECTOR_CONFIGS {
        int id PK
        string type
        string config_encrypted
        bool is_active
        int department_id FK
    }
    STORAGE_ENTRIES {
        int id PK
        int user_id FK
        string file_key
        string bucket
        string filename
        jsonb metadata
    }
    STORAGE_BACKUP_LOGS {
        int id PK
        int entry_id FK
        string backup_status
        datetime timestamp
    }
    ANALYST_FEEDBACK {
        int id PK
        int analyst_id FK
        int event_id FK
        string feedback_type
        string notes
    }
    RETRAIN_LOGS {
        int id PK
        string triggered_by
        string status
        jsonb metrics
        datetime timestamp
    }
    AGENT_TOKENS {
        int id PK
        string device_id
        string token_hash
        int user_id FK
        datetime created_at
    }
```

---

## 2. Cardinality Notes

- `departments 1 - N users`: one department has many users; a department's `hod_id`
  is itself a `users.id`, so there is a reciprocal reference (not shown as a separate
  relation to avoid a misleading cycle in the diagram).
- `users 1 - N raw_events / normalized_events`: every behavioral event belongs to
  exactly one user.
- `raw_events 1 - 0..1 anomaly_scores`: an anomaly score is computed per processed
  event (not every raw event necessarily has one yet - e.g. before the LSTM has 10
  days of history, Signal A still resolves via the XGBoost-only fallback, so the row
  exists but `lstm_score` may be null).
- `alerts 1 - N alert_channel_logs`: one alert can be dispatched across multiple
  channels (email, Slack, dashboard), each logged separately.
- `incident_cases` has two independent FKs into `users`: the affected `user_id` and
  the assigned `analyst_id` - these are different roles of the same table, not a
  cycle.
- `asset_registry` informs `risk_scores.signal_d` through a service-layer lookup
  chain (see `LOW_LEVEL_DESIGN.md` §1), not a direct foreign key - the relationship
  shown is logical/computed, not a DB-enforced constraint.

For exact column types and nullability, read the SQLAlchemy model files directly
(`backend/app/models/*.py`) rather than relying on this diagram, which is a design
reference, not a generated schema dump.

---

*Last updated: 2026-12-03*
