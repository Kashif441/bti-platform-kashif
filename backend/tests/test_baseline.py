
import sys
import os

# Automatically detect and add the backend root and app/services directory to sys.path
current_dir = os.path.dirname(os.path.abspath(__file__))
# Check common locations for baseline_service.py
candidate_paths = [
    current_dir,
    os.path.abspath(os.path.join(current_dir, "..")),
    os.path.abspath(os.path.join(current_dir, "..", "..")),
    os.path.abspath(os.path.join(current_dir, "services")),
    os.path.abspath(os.path.join(current_dir, "..", "services")),
    os.path.abspath(os.path.join(current_dir, "..", "app", "services")),
]
for p in candidate_paths:
    if p not in sys.path:
        sys.path.insert(0, p)

try:
    from app.services.baseline_service import BaselineService
except ImportError:
    try:
        from baseline_service import BaselineService
    except ImportError as e:
        print(f"❌ Could not import BaselineService. Searched paths: {candidate_paths}")
        raise e

print("=" * 60)
print("🧪 TESTING BEHAVIORAL BASELINE SERVICE (SIGNAL B)")
print("=" * 60)

service = BaselineService()

# 1. Simulate 14 days of an accountant's normal daily routine
accountant_history = [
    {"login_count": 1, "after_hours_logins": 0, "file_ops_count": 8, "exe_file_count": 0, "device_events": 0, "emails_sent": 5, "emails_after_hours": 0},
    {"login_count": 1, "after_hours_logins": 0, "file_ops_count": 10, "exe_file_count": 0, "device_events": 0, "emails_sent": 7, "emails_after_hours": 0},
    {"login_count": 1, "after_hours_logins": 0, "file_ops_count": 7, "exe_file_count": 0, "device_events": 0, "emails_sent": 4, "emails_after_hours": 0},
    {"login_count": 1, "after_hours_logins": 0, "file_ops_count": 12, "exe_file_count": 0, "device_events": 0, "emails_sent": 6, "emails_after_hours": 0},
] * 3  # 12 days of history

profile = service.compute_baseline_stats(accountant_history)
print(f"✅ Baseline Profile computed for {profile['history_days']} days of history.")
print(f"  → file_ops_count baseline: mean={profile['dimensions']['file_ops_count']['mean']}, std={profile['dimensions']['file_ops_count']['std']}")

# Test Case 1: Normal Day for this user
normal_today = {"login_count": 1, "after_hours_logins": 0, "file_ops_count": 9, "exe_file_count": 0, "device_events": 0, "emails_sent": 5, "emails_after_hours": 0}
sig_b_normal = service.compute_deviation(normal_today, profile)
print(f"\n1. Normal Day Signal B:       {sig_b_normal:.4f}  (Expected close to 0.0)")

# Test Case 2: Abnormal Spike (e.g. 150 file operations + 5 USB device events)
threat_today = {"login_count": 2, "after_hours_logins": 1, "file_ops_count": 150, "exe_file_count": 2, "device_events": 5, "emails_sent": 20, "emails_after_hours": 8}
sig_b_threat = service.compute_deviation(threat_today, profile)
print(f"2. Abnormal Spike Signal B:   {sig_b_threat:.4f}  (Expected high > 0.70)")

# Test Case 3: Cold Start User (Only 1 day of history)
new_user_profile = {"history_days": 1, "dimensions": profile["dimensions"]}
sig_b_cold_start = service.compute_deviation(threat_today, new_user_profile)
print(f"3. Cold Start Damped Score:   {sig_b_cold_start:.4f}  (Damped by 50%: {sig_b_threat * 0.5:.4f})")

assert sig_b_normal < 0.20, "Normal behavior should produce minimal Signal B"
assert sig_b_threat > 0.60, "Abnormal spike should produce high Signal B"
assert sig_b_cold_start < sig_b_threat, "Cold start must damp deviation"

print("\n" + "=" * 60)
print("🎉 ALL BASELINE Z-SCORE & COLD START TESTS PASSED!")
print("=" * 60)
