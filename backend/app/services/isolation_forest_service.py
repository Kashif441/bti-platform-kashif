"""
Isolation Forest Inference Service
Provides tabular anomaly scoring using Day 2 trained model.
"""
import os
import json
import joblib
import numpy as np
from typing import Dict, Any, List, Optional
import logging

logger = logging.getLogger("bti.ml.isolation_forest")

class IsolationForestService:
    _instance: Optional["IsolationForestService"] = None

    def __init__(self, artifacts_dir: str):
        self.artifacts_dir = artifacts_dir
        self.model = None
        self.scaler = None
        self.feature_columns: List[str] = []
        self.is_loaded = False

    @classmethod
    def get_instance(cls, artifacts_dir: Optional[str] = None) -> "IsolationForestService":
        if cls._instance is None:
            if artifacts_dir is None:
                base_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
                artifacts_dir = os.path.join(base_dir, "ml_artifacts")
            cls._instance = cls(artifacts_dir)
            cls._instance.load()
        return cls._instance

    def load(self):
        """Loads model, scaler, and feature definitions into memory."""
        try:
            model_path = os.path.join(self.artifacts_dir, "isolation_forest_retrained.pkl")
            scaler_path = os.path.join(self.artifacts_dir, "if_scaler_retrained.pkl")
            cols_path = os.path.join(self.artifacts_dir, "feature_columns.json")

            logger.info(f"Loading Isolation Forest artifacts from {self.artifacts_dir}...")
            self.model = joblib.load(model_path)
            self.scaler = joblib.load(scaler_path)

            with open(cols_path, "r") as f:
                config = json.load(f)
                if isinstance(config, list):
                    self.feature_columns = config
                elif isinstance(config, dict) and "features" in config:
                    self.feature_columns = config["features"]
                elif isinstance(config, dict) and "feature_columns" in config:
                    self.feature_columns = config["feature_columns"]
                else:
                    self.feature_columns = [
                        'login_count', 'after_hours_logins', 'logoff_count', 'file_ops_count',
                        'exe_file_count', 'http_count', 'unique_urls', 'device_events',
                        'emails_sent', 'emails_after_hours', 'avg_attachments',
                        'session_ratio', 'after_hrs_ratio'
                    ]

            self.is_loaded = True
            logger.info(f"✅ Isolation Forest loaded ({len(self.feature_columns)} features).")
        except Exception as e:
            logger.error(f"❌ Failed to load Isolation Forest: {e}")
            raise e

    def predict(self, feature_dict: Dict[str, float]) -> float:
        """
        Receives daily feature values, extracts ordered vector, scales,
        and scores anomaly.
        
        Returns:
            Normalized anomaly score in range [0.0, 1.0].
            Higher score = more anomalous.
        """
        if not self.is_loaded:
            raise RuntimeError("IsolationForestService is not loaded.")

        # Build feature vector in the exact training order
        vector = [float(feature_dict.get(col, 0.0)) for col in self.feature_columns]
        X = np.array([vector])

        # StandardScale
        X_scaled = self.scaler.transform(X)

        # Raw decision function: negative values indicate anomaly, positive normal
        raw_score = float(self.model.decision_function(X_scaled)[0])

        # Sigmoid normalization mapping (-0.35, +0.15) to [0.0, 1.0]
        # Invert so higher value = higher risk
        norm_score = 1.0 / (1.0 + np.exp(raw_score * 8.0))
        return float(np.clip(norm_score, 0.0, 1.0))