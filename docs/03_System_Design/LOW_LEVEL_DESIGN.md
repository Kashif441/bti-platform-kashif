# BTI Platform - Low-Level Design

Deep dive into the three most algorithmically significant mechanisms in the platform:
the 4-signal risk fusion, the sigmoid risk calibration, and the agent-token HMAC
authentication path. For the broader pipeline sequence these sit inside, see
`HIGH_LEVEL_DESIGN.md`; for the DB tables referenced below, see `DATABASE_DESIGN.md`.

---

## 1. Signal Fusion (Signals A–D)

### Signal A - ML Anomaly Score

```
XGBoost path (always available):
    features → xgb_scaler.transform() → XGBClassifier.predict_proba()[:, 1]
    xgb_score ∈ [0, 1]

LSTM Autoencoder path (requires ≥10 days of per-user history):
    10-day sequence of 13 CERT features → lstm_scaler.transform()
    → LSTM Autoencoder.predict() → reconstruction_error
    lstm_score = min(reconstruction_error / lstm_threshold, 1.0) ∈ [0, 1]

Fusion:
    if ≥10 days history available:
        A = 0.9 × lstm_score + 0.1 × xgb_score
    else:
        A = xgb_score                               # cold-start fallback

Isolation Forest (supplemental, not weighted into A directly):
    if_score from IsolationForestService - stored alongside A for analyst
    feedback (TP/FP) and precision/recall reporting, not part of the risk formula.
```

LSTM is weighted far higher than XGBoost (0.9 vs 0.1) because it captures temporal
drift in a user's own behavior, which is the stronger signal for insider threat once
enough history exists; XGBoost acts as the always-available fallback and a stabilizer.

### Signal B - Baseline Deviation

```
Per user, per CERT feature, over a 14-day rolling window:
    mean_i, std_i  (computed nightly by BaselineService)

deviation = Σ_i |feature_i − mean_i| / std_i          (sum of 13 per-feature z-scores)

B = sigmoid(deviation / 13) ∈ [0, 1]
```

Dividing by 13 normalizes the z-score sum before the sigmoid squash, so B stays
well-behaved regardless of how many of the 13 features move at once.

### Signal C - Context Indicators (rule-based, additive)

```
C = min(sum, 1.0), where:
    after_hrs_ratio > 0.5    → +0.3
    device_events > 0        → +0.2
    exe_file_count > 10      → +0.2
    emails_after_hours > 5   → +0.3
```

This is a deliberately simple, auditable rule set rather than a learned model -
analysts can read the exact trigger conditions directly from the SHAP/explanation
output without needing to interpret a black box.

### Signal D - Asset Tier Resolution Chain

Resolved by `asset_service.py` in this order, stopping at the first match:

```
1. Payload field    - event already carries asset_tier (set by Electron Agent
                        or a connector) → use directly
2. DB registry       - event carries asset_id → look up tier in asset_registry
3. Keyword mapping    - asset_type matches a keyword
                        (e.g. "database" → TIER1, "vpn" → TIER2, "printer" → TIER3)
4. Default            → TIER2

D-score by tier:
    TIER1 (Critical)      = 1.00
    TIER2 (Confidential)  = 0.75
    TIER3 (Internal)      = 0.50
    TIER4 (Public)        = 0.25   [gap: missing from risk_engine.py's tier map as of
                                      the 2026-10-03 audit - falls back to 0.50 instead
                                      of 0.25; verify against current risk_engine.py
                                      before relying on this]
```

> Lookup by resource-name string (matching a filename like `Payroll_Q3.xlsx` against
> the registry) is **not implemented** - only numeric `asset_id` lookups are. This is
> a known gap, not a bug; see `docs/module-implementation-comparison.md` §M1.1.

---

## 2. Risk Score Calibration

```
R_raw = 0.40×A + 0.35×B + 0.15×C + 0.10×D
R     = sigmoid(R_raw) ∈ [0, 1]

Display score (0–100):
    display_score = round(R × 100)

Risk band:
    LOW       R < 0.30
    MEDIUM    0.30 ≤ R < 0.60
    HIGH      0.60 ≤ R < 0.85
    CRITICAL  R ≥ 0.85
```

The weight split (0.40/0.35/0.15/0.10) favors the ML anomaly signal (A) and the
behavioral baseline deviation (B) over contextual rules (C) and static asset
sensitivity (D) - the platform is designed to flag *behavior that looks different for
this specific user*, with asset sensitivity acting as a smaller multiplier rather than
the primary driver. Weights are tunable at runtime via `PUT /risk/weights` (admin-only,
validated to sum to 1.0) but are **not persisted** - a backend restart resets them to
the defaults above (known gap, see `docs/module-implementation-comparison.md` §M4).

Separately, `module-implementation-comparison.md` documents an additional probabilistic
layer (`M4.2`) applying `P = 1/(1+e^{-R})` with `scale=6, shift=0.35` to produce the
display score - if that calibration is active, treat it as superseding the plain
`R × 100` rounding above; confirm the exact live formula in `risk_engine.py` before
quoting precise numbers in analysis.

---

## 3. Agent Token Authentication (HMAC-SHA256)

```
Provisioning:
    token = secrets.token_hex(32)          # 64 hex chars, 256 bits entropy, shown once
    digest = HMAC-SHA256(key=DB_HMAC_SECRET, msg=token)
    store digest in agent_tokens.token_hash

Validation (every ingestion request):
    incoming_token = request header value
    digest = HMAC-SHA256(key=DB_HMAC_SECRET, msg=incoming_token)
    SELECT ... FROM agent_tokens WHERE token_hash = digest
    → match: resolve device_id/user_id, proceed
    → no match: 401 Unauthorized
```

Both a plaintext `secrets.token_hex(32)` value and its HMAC-SHA256 digest are 64 hex
characters - length alone never proves which state a stored value is in. All backend
instances sharing the `agent_tokens` table **must** use the same `DB_HMAC_SECRET`, or
validation fails unpredictably across instances. Migration `024_hash_agent_tokens`
performs the one-time plaintext→digest conversion and must run *before* the new
application code is deployed, or every agent request 401s until it completes.

Full secret generation, storage-location guidance, rotation procedure, and recovery-if-lost
steps are intentionally not repeated here - see `docs/SECRET_MANAGEMENT.md` for the complete
and authoritative procedure. Never place an actual secret value in any document.

---

*Last updated: 2026-12-03*
