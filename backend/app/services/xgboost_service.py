"""
XGBoost Supervised Classifier Inference Service
Replaces Isolation Forest for single-day tabular anomaly scoring.
Trained on CERT v4.2 labeled data - provides significantly higher AUROC (~0.80+)
for Day-1 users where LSTM sequence data is unavailable.
"""
import os
import json
import joblib
import numpy as np
from typing import Dict, List, Optional
import logging

logger = logging.getLogger("bti.ml.xgboost")


class XGBoostService:
    _instance: Optional["XGBoostService"] = None

    def __init__(self, artifacts_dir: str):
        self.artifacts_dir = artifacts_dir
        self.model = None
        self.scaler = None
        self.feature_columns: List[str] = []
        self.is_loaded = False

    @classmethod
    def get_instance(cls, artifacts_dir: Optional[str] = None) -> "XGBoostService":
        if cls._instance is None:
            if artifacts_dir is None:
                base_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
                artifacts_dir = os.path.join(base_dir, "ml_artifacts")
            cls._instance = cls(artifacts_dir)
            cls._instance.load()
        return cls._instance

    def load(self):
        try:
            model_path  = os.path.join(self.artifacts_dir, "xgb_model.pkl")
            scaler_path = os.path.join(self.artifacts_dir, "xgb_scaler.pkl")
            cols_path   = os.path.join(self.artifacts_dir, "feature_columns.json")

            logger.info(f"Loading XGBoost artifacts from {self.artifacts_dir}...")
            self.model  = joblib.load(model_path)
            self.scaler = joblib.load(scaler_path)

            with open(cols_path, "r") as f:
                config = json.load(f)
                if isinstance(config, list):
                    self.feature_columns = config
                elif isinstance(config, dict):
                    self.feature_columns = config.get("features") or config.get("feature_columns", [])

            if not self.feature_columns:
                self.feature_columns = [
                    "login_count", "after_hours_logins", "logoff_count", "file_ops_count",
                    "exe_file_count", "http_count", "unique_urls", "device_events",
                    "emails_sent", "emails_after_hours", "avg_attachments",
                    "session_ratio", "after_hrs_ratio",
                ]

            self.is_loaded = True
            logger.info(f"✅ XGBoost classifier loaded ({len(self.feature_columns)} features).")
        except Exception as e:
            logger.error(f"❌ Failed to load XGBoost model: {e}")
            raise e

    def reload(self) -> None:
        """Hot-reload model artifacts from disk without restarting the container."""
        logger.info("XGBoostService: reloading model artifacts...")
        self.is_loaded = False
        self.model  = None
        self.scaler = None
        self.load()
        logger.info("✅ XGBoostService: hot-reload complete.")

    def predict(self, feature_dict: Dict[str, float]) -> float:
        """
        Receives daily feature values and returns insider threat probability.

        Returns:
            Float in [0.0, 1.0] - probability of insider threat.
            Higher = more suspicious.
        """
        if not self.is_loaded:
            raise RuntimeError("XGBoostService is not loaded.")

        vector = [float(feature_dict.get(col, 0.0)) for col in self.feature_columns]
        X = np.array([vector])
        X_scaled = self.scaler.transform(X)

        # predict_proba returns [[prob_normal, prob_insider]]
        prob_insider = float(self.model.predict_proba(X_scaled)[0][1])
        return float(np.clip(prob_insider, 0.0, 1.0))
