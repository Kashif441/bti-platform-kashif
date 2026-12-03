"""
LSTM Autoencoder Inference Service
Provides temporal sequence anomaly scoring using Day 3 trained model.
"""
import os
import json
import joblib
import numpy as np
from typing import List, Dict, Any, Optional
import logging

logger = logging.getLogger("bti.ml.lstm")

class LSTMService:
    _instance: Optional["LSTMService"] = None

    def __init__(self, artifacts_dir: str):
        self.artifacts_dir = artifacts_dir
        self.model = None
        self.scaler = None
        self.threshold: float = 0.1002
        self.window_size: int = 10
        self.feature_columns: List[str] = []
        self.is_loaded = False

    @classmethod
    def get_instance(cls, artifacts_dir: Optional[str] = None) -> "LSTMService":
        if cls._instance is None:
            if artifacts_dir is None:
                base_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
                artifacts_dir = os.path.join(base_dir, "ml_artifacts")
            cls._instance = cls(artifacts_dir)
            cls._instance.load()
        return cls._instance

    @staticmethod
    def _build_architecture(window_size: int, n_features: int):
        """Rebuilds LSTM Autoencoder with Attention - matches Kaggle training architecture."""
        import tensorflow as tf
        import tensorflow.keras.backend as K
        from tensorflow.keras.models import Model
        from tensorflow.keras.layers import (Input, LSTM, Dense, RepeatVector,
                                              TimeDistributed, Dropout,
                                              Multiply, Softmax, Lambda)

        inputs = Input(shape=(window_size, n_features), name='input')
        x = LSTM(128, return_sequences=True,  name='enc_lstm1')(inputs)
        x = Dropout(0.2)(x)
        x = LSTM(64,  return_sequences=True,  name='enc_lstm2')(x)
        x = Dropout(0.2)(x)
        attn_scores  = Dense(1, activation='tanh')(x)
        attn_weights = Softmax(axis=1)(attn_scores)
        context      = Multiply()([x, attn_weights])
        encoded      = Lambda(lambda t: K.sum(t, axis=1), name='bottleneck')(context)
        encoded      = Dense(32, activation='relu')(encoded)
        x = RepeatVector(window_size)(encoded)
        x = LSTM(64,  return_sequences=True,  name='dec_lstm1')(x)
        x = Dropout(0.2)(x)
        x = LSTM(128, return_sequences=True,  name='dec_lstm2')(x)
        outputs = TimeDistributed(Dense(n_features), name='output')(x)
        model = Model(inputs, outputs, name='LSTM_Autoencoder_Attention')
        model.compile(optimizer='adam', loss='mse')
        return model

    def load(self):
        """Loads Keras model, MinMaxScaler, and threshold config."""
        try:
            import tensorflow as tf

            model_path = os.path.join(self.artifacts_dir, "lstm_model.keras")
            scaler_path = os.path.join(self.artifacts_dir, "lstm_scaler.pkl")
            config_path = os.path.join(self.artifacts_dir, "lstm_threshold.json")

            # Load config first so we know window_size and n_features
            with open(config_path, "r") as f:
                config = json.load(f)
                self.threshold     = float(config.get("threshold", 0.1002))
                self.window_size   = int(config.get("window_size", 10))
                self.feature_columns = config.get("feature_columns", [])
            n_features = len(self.feature_columns) or config.get("n_features", 13)

            logger.info(f"Loading LSTM artifacts from {self.artifacts_dir}...")
            # Rebuild architecture then load weights (avoids Keras 2→3 Lambda incompatibility)
            self.model = self._build_architecture(self.window_size, n_features)
            self.model.load_weights(model_path)

            if os.path.exists(scaler_path):
                self.scaler = joblib.load(scaler_path)
            else:
                self.scaler = joblib.load(os.path.join(self.artifacts_dir, "if_scaler_retrained.pkl"))

            self.is_loaded = True
            logger.info(f"✅ LSTM Autoencoder loaded (Window: {self.window_size}, Threshold: {self.threshold:.6f}).")
        except Exception as e:
            logger.error(f"❌ Failed to load LSTM model: {e}")
            raise e

    def reload(self) -> None:
        """Hot-reload model artifacts from disk without restarting the container."""
        logger.info("LSTMService: reloading model artifacts...")
        self.is_loaded = False
        self.model  = None
        self.scaler = None
        self.load()
        logger.info("✅ LSTMService: hot-reload complete.")

    def predict_sequence(self, sequence_data: List[Dict[str, float]]) -> Dict[str, Any]:
        """
        Receives an ordered list of daily feature dicts (up to window_size days).
        
        Returns:
            Dict containing:
              - anomaly_score: float in [0.0, 1.0]
              - reconstruction_error: raw MSE
              - threshold: anomaly threshold
              - is_anomalous: bool
        """
        if not self.is_loaded:
            raise RuntimeError("LSTMService is not loaded.")

        # Pad or slice to window_size
        if len(sequence_data) < self.window_size:
            # Repeat earliest available entry to satisfy input dimension
            padding_needed = self.window_size - len(sequence_data)
            sequence_data = [sequence_data[0]] * padding_needed + sequence_data
        elif len(sequence_data) > self.window_size:
            sequence_data = sequence_data[-self.window_size:]

        # Transform to numpy array (10, 13)
        matrix = []
        for day_features in sequence_data:
            row = [float(day_features.get(col, 0.0)) for col in self.feature_columns]
            matrix.append(row)

        X = np.array(matrix)
        # Per-user z-score normalization - matches training (v2 model)
        mean = X.mean(axis=0)
        std  = X.std(axis=0)
        std[std == 0] = 1.0
        X_scaled = (X - mean) / std
        X_batch = np.expand_dims(X_scaled, axis=0) # (1, 10, 13)

        # Predict reconstruction
        reconstructed = self.model.predict(X_batch, verbose=0)
        mse = float(np.mean(np.square(X_batch - reconstructed)))

        # Normalized score: relative to threshold
        # Score = 0.5 at threshold; > 0.5 is anomalous
        normalized_score = float(np.clip(mse / (self.threshold * 2.0), 0.0, 1.0))

        return {
            "anomaly_score": round(normalized_score, 4),
            "reconstruction_error": round(mse, 6),
            "threshold": self.threshold,
            "is_anomalous": mse > self.threshold
        }