"""
Day 4 Smoke Test: ML Inference Services
"""
import sys
import os
sys.path.insert(0, os.path.abspath("."))

from app.services.isolation_forest_service import IsolationForestService
from app.services.lstm_service import LSTMService

print("=== 🧪 TESTING DAY 4 ML INFERENCE SERVICES ===")

# 1. Test Isolation Forest
print("\n1. Testing Isolation Forest Service...")
if_service = IsolationForestService.get_instance()

# Normal user sample
normal_features = {
    'login_count': 1, 'after_hours_logins': 0, 'logoff_count': 1,
    'file_ops_count': 12, 'exe_file_count': 0, 'http_count': 85,
    'unique_urls': 18, 'device_events': 0, 'emails_sent': 4,
    'emails_after_hours': 0, 'avg_attachments': 0.25,
    'session_ratio': 1.0, 'after_hrs_ratio': 0.0
}
if_score_normal = if_service.predict(normal_features)
print(f"  Normal behavior IF score:  {if_score_normal:.4f} (Expected < 0.5)")

# Threat scenario sample (heavy USB device usage, after-hours logins, exe executions)
anomalous_features = {
    'login_count': 5, 'after_hours_logins': 4, 'logoff_count': 5,
    'file_ops_count': 320, 'exe_file_count': 18, 'http_count': 450,
    'unique_urls': 90, 'device_events': 12, 'emails_sent': 45,
    'emails_after_hours': 35, 'avg_attachments': 4.5,
    'session_ratio': 0.8, 'after_hrs_ratio': 0.85
}
if_score_threat = if_service.predict(anomalous_features)
print(f"  Threat scenario IF score:  {if_score_threat:.4f} (Expected > 0.5)")

# 2. Test LSTM Autoencoder
print("\n2. Testing LSTM Autoencoder Service...")
lstm_service = LSTMService.get_instance()

normal_seq = [normal_features] * 10
lstm_res_normal = lstm_service.predict_sequence(normal_seq)
print(f"  Normal sequence score:     {lstm_res_normal['anomaly_score']} (MSE: {lstm_res_normal['reconstruction_error']})")

threat_seq = [normal_features] * 8 + [anomalous_features] * 2
lstm_res_threat = lstm_service.predict_sequence(threat_seq)
print(f"  Threat sequence score:     {lstm_res_threat['anomaly_score']} (MSE: {lstm_res_threat['reconstruction_error']})")

print("\n3. Testing Ensemble Fusion (90% LSTM + 10% IF)...")
combined_score = 0.9 * lstm_res_threat['anomaly_score'] + 0.1 * if_score_threat
print(f"  Ensemble Combined Signal A: {combined_score:.4f}")

assert 0.0 <= if_score_normal <= 1.0
assert 0.0 <= lstm_res_normal['anomaly_score'] <= 1.0
print("\n✅ ALL ML INFERENCE SMOKE TESTS PASSED!")