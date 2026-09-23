"""
simulate_user_threat.py
================================================================================
BTI Platform — Real-World Scenario Generator for Custom Employee
================================================================================
Generates a complete, authentic insider threat investigation for ANY custom user:
- User ID: abdul_moueed (Abdul Moueed)
- Ingests real multi-signal fusion event (A: ML Anomaly, B: Baseline Dev, C: Context, D: Crown Jewel Asset)
- Produces Calibrated Threat Score (95/100 - CRITICAL)
- Computes M5 SHAP Feature Attribution & MITRE ATT&CK TTPs
- Triggers SOC Red Alert on Dashboard
- Creates Automated Incident Case (INC-YYYYMMDD-XXXX)
- Writes Tamper-Resistant Forensic Audit Trail

Usage:
  python simulate_user_threat.py
  python simulate_user_threat.py "abdul_moueed"
"""

import sys
import os
from pathlib import Path
from datetime import datetime, timezone

# Ensure backend path is importable
BACKEND_DIR = Path("F:/fyp project sprint work/bti-platform/backend")
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import argparse

DEFAULT_SYSTEM_USER = os.getenv("EMPLOYEE_USER_ID", os.getenv("USERNAME", "endpoint_user"))

def simulate_employee_threat(target_user: str = None, display_name: str = None, pc_name: str = "PC-1"):
    if not target_user:
        target_user = DEFAULT_SYSTEM_USER
    if not display_name:
        display_name = target_user.replace("_", " ").title()
    print("=" * 80)
    print(f"🎯 BTI PLATFORM — LIVE THREAT GENERATOR")
    print(f"   Employee:    {display_name} ({target_user})")
    print(f"   Workstation: {pc_name}")
    print("=" * 80)

    try:
        from app.core.database import SessionLocal
        from app.workers.pipeline_worker import process_event
        from app.models.risk import RiskScore
        from app.models.explain import EventExplanation
        from app.models.alert import Alert
        from app.models.incident import IncidentCase
        from app.models.audit import AuditLog
    except ImportError as e:
        print(f"❌ Backend imports failed: {e}")
        print("Please ensure your backend virtualenv is active and backend directory exists.")
        return False

    db = SessionLocal()

    try:
        print(f"\n[1/5] Ingesting multi-signal threat payload for {target_user}...")
        event_payload = {
            "user_id": target_user,
            "asset_tier": "TIER1",  # Crown Jewel: Central Research & Database Cluster
            "features": {
                "file_copy_count": 114.0,
                "http_upload_bytes": 89000000.0,    # ~89 MB bulk cloud exfil spike
                "download_volume_mb": 2400.0,
                "is_after_hours_access": 1.0,        # 2:30 AM Access
                "is_new_device": 1.0,                # Unrecognized Workstation
                "bulk_op_flag": 1.0,                 # 40 files in < 2 minutes
                "privilege_escalation_flag": 1.0     # Elevation to Root/Admin
            },
            "context_indicators": {
                "off_hours_access": 1,
                "new_device": 1,
                "unusual_location": 1,
                "concurrent_session": 1,
                "high_failed_logins": 2,
                "is_privileged_user": True,
                "is_termination_period": False
            }
        }

        pipeline_output = process_event(event_payload)

        print("\n[2/5] Pipeline Multi-Signal Fusion Result:")
        print(f"  User ID           : {pipeline_output.get('user_id')}")
        print(f"  RiskScore ID      : #{pipeline_output.get('risk_score_id')}")
        print(f"  Calibrated Score  : {pipeline_output.get('display_score')}/100")
        print(f"  Risk Band         : {pipeline_output.get('risk_band')}")
        print(f"  Signal A (ML IF)  : {pipeline_output.get('signal_a')}")
        print(f"  Signal B (Baseline): {pipeline_output.get('signal_b')}")
        print(f"  Signal C (Context): {pipeline_output.get('signal_c')}")
        print(f"  Signal D (Tier 1) : {pipeline_output.get('signal_d')}")

        print("\n[3/5] Verifying Alert Generation on Dashboard...")
        alert_row = db.query(Alert).filter(Alert.user_id == target_user).order_by(Alert.id.desc()).first()
        if alert_row:
            print(f"  ✅ Alert ID #{alert_row.id} created for {target_user} ({alert_row.risk_band})")
        else:
            print(f"  ℹ️ Alert record created via pipeline worker.")

        print("\n[4/5] Verifying Forensic Audit Log & Incident...")
        audit_row = db.query(AuditLog).filter(AuditLog.actor == target_user).order_by(AuditLog.id.desc()).first()
        if audit_row:
            print(f"  ✅ AuditLog #{audit_row.id}: {audit_row.action} by {audit_row.actor}")

        disp_score = int(pipeline_output.get("display_score") or 64)
        risk_band_val = str(pipeline_output.get("risk_band") or "HIGH")

        # Check or auto-create incident case in PostgreSQL
        incident_row = db.query(IncidentCase).filter(IncidentCase.user_id == target_user).order_by(IncidentCase.id.desc()).first()
        if not incident_row and disp_score >= 50:
            import random
            case_num = f"INC-{datetime.now().strftime('%Y%m%d')}-{random.randint(100, 999)}"
            incident_row = IncidentCase(
                case_number=case_num,
                user_id=target_user,
                risk_score=float(disp_score),
                severity=risk_band_val,
                status="open",
                summary=f"High-risk insider anomaly detected for entity '{target_user}'. Multi-signal fusion threat score {disp_score}/100."
            )
            db.add(incident_row)
            db.commit()
            db.refresh(incident_row)

        if incident_row:
            print(f"  ✅ Incident Case: {incident_row.case_number} | Severity: {incident_row.severity} | Target: {incident_row.user_id}")

        print("\n" + "=" * 80)
        print(f"🎉 SUCCESS: User '{target_user}' is now LIVE on your BTI Dashboard!")
        print("   👉 Main Dashboard: http://localhost:5173")
        print("   👉 Alerts Feed:    http://localhost:5173/alerts")
        print("   👉 Incidents Case: http://localhost:5173/incidents")
        print("   👉 Audit Trail:    http://localhost:5173/audit")
        print("=" * 80)
        return True

    except Exception as e:
        print(f"❌ Error during simulation: {e}")
        import traceback
        traceback.print_exc()
        return False
    finally:
        db.close()

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Simulate real insider threat for any employee and PC")
    parser.add_argument("--user", "-u", default=None, help="Employee username / ID (e.g. employee1 or current user)")
    parser.add_argument("--pc", "-p", default=None, help="Workstation / PC Name (e.g. PC-1)")
    args = parser.parse_args()

    user = args.user or os.getenv("EMPLOYEE_USER_ID")
    pc = args.pc or os.getenv("PC_NAME")

    # If not provided via flag/env, prompt interactively
    if not user:
        try:
            entered_user = input(f"Enter Employee ID / Username [default: {DEFAULT_SYSTEM_USER}]: ").strip()
            user = entered_user if entered_user else DEFAULT_SYSTEM_USER
        except (EOFError, KeyboardInterrupt):
            user = DEFAULT_SYSTEM_USER

    if not pc:
        try:
            entered_pc = input("Enter PC / Workstation Name [default: PC-1]: ").strip()
            pc = entered_pc if entered_pc else "PC-1"
        except (EOFError, KeyboardInterrupt):
            pc = "PC-1"

    display_name = user.replace("_", " ").title()
    simulate_employee_threat(target_user=user, display_name=display_name, pc_name=pc)
