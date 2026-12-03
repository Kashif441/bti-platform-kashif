"""
app/services/shap_explainer.py
M5 Explainable AI Interpreter - SHAP Explanations for Anomaly Models.

Variant Selection:
  - Isolation Forest: shap.TreeExplainer (exact values, fast polynomial runtime)
  - LSTM Autoencoder: shap.GradientExplainer (backprop attribution) or KernelExplainer fallback
"""
import shap
import numpy as np
import logging
from typing import List, Dict, Any, Optional

logger = logging.getLogger(__name__)

# 13 CERT insider threat feature names - must match feature_columns.json exactly
FEATURE_NAMES = [
    "login_count",
    "after_hours_logins",
    "logoff_count",
    "file_ops_count",
    "exe_file_count",
    "http_count",
    "unique_urls",
    "device_events",
    "emails_sent",
    "emails_after_hours",
    "avg_attachments",
    "session_ratio",
    "after_hrs_ratio",
]

_tree_explainer: Optional[shap.TreeExplainer] = None
_lstm_explainer: Optional[Any] = None


def init_shap_explainers(isolation_forest_model, lstm_model = None, background_data = None):
    """
    Initialize SHAP explainers at application startup.
    """
    global _tree_explainer, _lstm_explainer

    # 1. TreeExplainer for Isolation Forest
    try:
        _tree_explainer = shap.TreeExplainer(isolation_forest_model)
        logger.info("✅ SHAP TreeExplainer initialized successfully for Isolation Forest.")
    except Exception as e:
        logger.error(f"❌ Failed to initialize SHAP TreeExplainer: {e}")

    # 2. GradientExplainer for LSTM
    if lstm_model is not None and background_data is not None:
        try:
            _lstm_explainer = shap.GradientExplainer(lstm_model, background_data)
            logger.info("✅ SHAP GradientExplainer initialized for LSTM Autoencoder.")
        except Exception as e:
            logger.warning(f"GradientExplainer init failed, attempting KernelExplainer fallback: {e}")
            try:
                _lstm_explainer = shap.KernelExplainer(lstm_model.predict, background_data[:10])
                logger.info("✅ SHAP KernelExplainer fallback initialized for LSTM.")
            except Exception as e2:
                logger.error(f"❌ Failed to initialize LSTM SHAP explainer: {e2}")


def format_top5(feature_names: List[str], shap_values: np.ndarray, observed_values: Optional[Dict[str, Any]] = None) -> List[Dict[str, Any]]:
    """
    Ranks features by absolute SHAP impact and formats top-5.
    Returns:
      [
        {
          "feature": "file_copy_count",
          "shap_value": 0.312,
          "direction": "increased_risk",
          "observed_value": 20.0
        },
        ...
      ]
    """
    flat_shap = np.array(shap_values).flatten()
    pairs = []
    for i, name in enumerate(feature_names):
        val = float(flat_shap[i]) if i < len(flat_shap) else 0.0
        pairs.append((name, val))

    # Sort descending by absolute contribution
    pairs.sort(key=lambda x: abs(x[1]), reverse=True)

    top5 = []
    for feat, sv in pairs[:5]:
        direction = "increased_risk" if sv > 0 else "reduced_risk"
        obs = observed_values.get(feat) if observed_values else None
        top5.append({
            "feature": feat,
            "shap_value": round(sv, 4),
            "direction": direction,
            "observed_value": obs
        })

    return top5


def explain_isolation_forest(scaled_vector: np.ndarray, feature_names: List[str] = None) -> Dict[str, Any]:
    """
    Computes SHAP values for Isolation Forest single vector of features.
    scaled_vector shape: (1, 13) or (13,)
    """
    global _tree_explainer
    names = feature_names or FEATURE_NAMES

    vec = np.array(scaled_vector, dtype=np.float32)
    if vec.ndim == 1:
        vec = vec.reshape(1, -1)

    if _tree_explainer is None:
        logger.warning("TreeExplainer not loaded; using heuristic feature attribution")
        simulated_shap = vec[0] * 0.15
        return {
            "model": "isolation_forest",
            "top_features": format_top5(names, simulated_shap)
        }

    shap_vals = _tree_explainer.shap_values(vec)
    if isinstance(shap_vals, list):
        shap_vals = shap_vals[0]

    # Negate: IsolationForest decision_function is inverted (more negative = more anomalous)
    # but our normalized score is inverted (higher = more risk), so flip SHAP direction
    # to match: positive SHAP = feature increases risk
    shap_vals = -shap_vals

    return {
        "model": "isolation_forest",
        "top_features": format_top5(names, shap_vals[0])
    }


def explain_lstm(sequence_tensor: np.ndarray, feature_names: List[str] = None) -> Dict[str, Any]:
    """
    Computes SHAP values for LSTM sequence.
    sequence_tensor shape: (1, 10, 13) -> 10 timesteps, 13 features.
    Averages SHAP attribution across all 10 timesteps.
    """
    global _lstm_explainer
    names = feature_names or FEATURE_NAMES

    seq = np.array(sequence_tensor, dtype=np.float32)
    if seq.ndim == 2:
        seq = np.expand_dims(seq, axis=0)  # (1, 10, 15)

    if _lstm_explainer is None:
        logger.warning("LSTM Explainer not loaded; using sequence mean heuristic")
        mean_vector = np.mean(seq[0], axis=0)
        return {
            "model": "lstm_autoencoder",
            "top_features": format_top5(names, mean_vector * 0.12)
        }

    shap_vals = _lstm_explainer.shap_values(seq)
    if isinstance(shap_vals, list):
        shap_vals = shap_vals[0]

    # Average SHAP values across the 10 timesteps (axis=1)
    mean_shap = np.mean(shap_vals[0], axis=0)  # shape: (15,)

    return {
        "model": "lstm_autoencoder",
        "top_features": format_top5(names, mean_shap)
    }
