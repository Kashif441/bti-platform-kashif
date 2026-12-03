"""
Quick XGBoost demo script - tests 6 user profiles and prints JSON results.
Run from backend/: python run_xgb_demo.py
"""
import sys, os, json
sys.path.insert(0, os.path.dirname(__file__))

from app.services.xgboost_service import XGBoostService

svc = XGBoostService.get_instance(os.path.join(os.path.dirname(__file__), "app", "ml_artifacts"))

PROFILES = [
    ("Alice (Normal)",      {"login_count":4,"after_hours_logins":0,"logoff_count":4,"file_ops_count":12,"exe_file_count":0,"http_count":55,"unique_urls":22,"device_events":0,"emails_sent":6,"emails_after_hours":0,"avg_attachments":0.2,"session_ratio":0.5,"after_hrs_ratio":0.0}),
    ("Bob (Slightly Off)",  {"login_count":6,"after_hours_logins":2,"logoff_count":5,"file_ops_count":40,"exe_file_count":2,"http_count":80,"unique_urls":30,"device_events":1,"emails_sent":15,"emails_after_hours":5,"avg_attachments":1.0,"session_ratio":0.55,"after_hrs_ratio":0.33}),
    ("Carol (Suspicious)",  {"login_count":10,"after_hours_logins":6,"logoff_count":8,"file_ops_count":120,"exe_file_count":8,"http_count":20,"unique_urls":8,"device_events":5,"emails_sent":30,"emails_after_hours":20,"avg_attachments":3.0,"session_ratio":0.8,"after_hrs_ratio":0.6}),
    ("Dave (USB Exfil)",    {"login_count":12,"after_hours_logins":8,"logoff_count":10,"file_ops_count":200,"exe_file_count":15,"http_count":5,"unique_urls":3,"device_events":12,"emails_sent":40,"emails_after_hours":30,"avg_attachments":4.5,"session_ratio":0.9,"after_hrs_ratio":0.65}),
    ("Eve (Mass Email)",    {"login_count":3,"after_hours_logins":3,"logoff_count":2,"file_ops_count":80,"exe_file_count":5,"http_count":10,"unique_urls":5,"device_events":2,"emails_sent":95,"emails_after_hours":90,"avg_attachments":5.0,"session_ratio":0.7,"after_hrs_ratio":1.0}),
    ("Frank (New User)",    {"login_count":1,"after_hours_logins":0,"logoff_count":1,"file_ops_count":3,"exe_file_count":0,"http_count":10,"unique_urls":5,"device_events":0,"emails_sent":1,"emails_after_hours":0,"avg_attachments":0.0,"session_ratio":0.5,"after_hrs_ratio":0.0}),
]

results = []
for name, features in PROFILES:
    score = svc.predict(features)
    if score >= 0.7:   band = "CRITICAL"
    elif score >= 0.5: band = "HIGH"
    elif score >= 0.3: band = "MEDIUM"
    else:              band = "LOW"
    results.append({"name": name, "score": round(score, 4), "band": band, "features": features})

print(json.dumps(results, indent=2))
