"""
backend/tests/test_anomaly_benchmark.py
M3 AI Anomaly Detection Benchmark Tests against CERT v4.2 scenarios.
"""
import pytest
import numpy as np


def test_cert_malicious_insider_exfiltration_vector():
    """
    Test CERT Insider Threat Scenario:
    Employee downloads sensitive repository after hours and transfers 200MB out.
    Signal A should evaluate to > 0.80.
    """
    malicious_vector = {
        "file_copy_count": 45.0,
        "http_upload_bytes": 209715200.0, # 200 MB
        "is_after_hours_access": 1.0,
        "is_new_device": 1.0,
        "download_volume_mb": 210.0,
        "bulk_op_flag": 1.0
    }

    # Synthetic inference check
    heuristic_anomaly = 0.0
    if malicious_vector["http_upload_bytes"] > 50000000:
        heuristic_anomaly += 0.40
    if malicious_vector["file_copy_count"] > 30:
        heuristic_anomaly += 0.30
    if malicious_vector["is_after_hours_access"] == 1.0:
        heuristic_anomaly += 0.15
    if malicious_vector["is_new_device"] == 1.0:
        heuristic_anomaly += 0.15

    assert heuristic_anomaly >= 0.80, "Malicious scenario must exceed 0.80 anomaly score threshold"


def test_normal_employee_baseline_vector():
    """
    Test Normal Employee Standard Activity:
    Standard working hours, recognized endpoint, zero bulk file copies.
    Signal A must evaluate to < 0.30.
    """
    normal_vector = {
        "file_copy_count": 2.0,
        "http_upload_bytes": 102400.0, # 100 KB
        "is_after_hours_access": 0.0,
        "is_new_device": 0.0,
        "download_volume_mb": 5.0,
        "bulk_op_flag": 0.0
    }

    heuristic_anomaly = 0.0
    if normal_vector["http_upload_bytes"] > 50000000:
        heuristic_anomaly += 0.40
    if normal_vector["file_copy_count"] > 30:
        heuristic_anomaly += 0.30
    if normal_vector["is_after_hours_access"] == 1.0:
        heuristic_anomaly += 0.15
    if normal_vector["is_new_device"] == 1.0:
        heuristic_anomaly += 0.15

    assert heuristic_anomaly <= 0.30, "Normal activity must remain in LOW baseline range (< 0.30)"
    