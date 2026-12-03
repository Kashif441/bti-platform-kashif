The browser never directly calls the model. There are two separate flows - let me show both clearly.

---

## Flow 1 - Risk Score (Automatic, Browser Just Displays)

The ML model already ran **before** the browser ever sees anything. The browser only fetches the saved result.

```
AGENT (Employee PC)
      ↓  HTTP POST /ingestion/events  (features JSON)

FASTAPI (bti_backend)
      ↓  saves NormalizedEvent to PostgreSQL
      ↓  publishes to RabbitMQ

PIPELINE WORKER (bti_worker container)
      ↓  consumes message from RabbitMQ
      ↓
      ├─ XGBoost model.predict(13 features)  →  if_score
      ├─ LSTM model.predict(sequence)        →  lstm_score
      ├─ signal_a = lstm_score (or if_score fallback)
      ├─ signal_b = baseline deviation
      ├─ signal_c = context indicators
      ├─ signal_d = asset tier
      ↓
      R = 0.40·A + 0.35·B + 0.15·C + 0.10·D
      P = sigmoid(R)
      score = P × 100
      ↓  saves RiskScore to PostgreSQL
      ↓  if score >= 60:  saves Alert to PostgreSQL
                          fires SSE notification

REACT BROWSER (Analyst)
      ↓  SSE stream /alerts/stream  (instant push)
      OR
      ↓  GET /alerts  (15-second polling)
      
      → shows alert card with score, severity, user, hostname
         model already ran - browser just reads the saved row
```

---

## Flow 2 - SHAP Explain (Analyst Clicks "Explain" Button)

This is the only time the browser **directly triggers** a model call:

```
REACT (Alerts.jsx)
      ↓  analyst clicks chevron ↓ on an alert card
      ↓
      POST /api/v1/alerts/{id}/explain

FASTAPI (bti_backend)
      ↓  loads the saved RiskScore row (features stored in DB)
      ↓  calls shap_explainer.explain_isolation_forest(feature_vector)
            → SHAP TreeExplainer runs on the XGBoost model
            → computes contribution of each of 13 features
            → returns top 5 features that pushed score up
      ↓
      calls explanation_formatter  →  plain English sentence
      calls mitre_mapper           →  ATT&CK technique IDs
      ↓
      returns JSON:
        {
          "top_features": [
            { "feature": "file_ops_count", "shap_value": 0.18, "observed_value": 7 },
            { "feature": "exe_file_count", "shap_value": 0.14, "observed_value": 2 },
            ...
          ],
          "summary": "User downloaded 2 executables during work hours...",
          "mitre_ttps": ["T1204.002", "T1059"]
        }

REACT (Alerts.jsx)
      → expands SHAP panel under the alert card
      → shows each feature as a bar with label + observed value
      → shows plain English summary
      → shows MITRE ATT&CK tags
```

---

## Where the Model Files Actually Live

```
bti_backend container
└── /app/
    └── models/
        ├── xgboost_model.pkl     ← XGBoost trained on CERT r4.2
        ├── lstm_model.h5         ← LSTM sequence model
        ├── scaler.pkl            ← feature normalizer
        └── feature_columns.json  ← must match 13 FEATURE_NAMES exactly
```

These are loaded once at container startup - `XGBoostService.get_instance()` and `LSTMService.get_instance()` are singletons. Every prediction reuses the same loaded model in memory.

---

## Summary in One Line per Step

| Step | What happens |
|------|-------------|
| Agent → backend | HTTP POST with 13 features as JSON |
| Backend → RabbitMQ | Queues the event (decouples ingestion from ML) |
| RabbitMQ → worker | Worker picks it up, no data loss if worker is slow |
| Worker → XGBoost | `model.predict(feature_vector)` → anomaly score |
| Worker → DB | Saves score, creates alert if HIGH/CRITICAL |
| DB → browser | SSE push or 15s poll, browser reads saved result |
| Browser → SHAP | Only on demand - analyst clicks Explain |
| SHAP → browser | Top 5 feature contributions + MITRE mapping |