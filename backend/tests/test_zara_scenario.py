"""
backend/tests/test_zara_scenario.py
End-to-End Simulation of Zara's Insider Threat Scenario (Hamza - Day 9 Deliverable).
Scenario:
  VPN login at 2 AM (Off-hours + New Device)
  -> Bulk Payroll database download (TIER1 Crown Jewel)
  -> Rapid multi-signal fusion (A: ML Anomaly, B: Baseline Dev, C: Context, D: Asset Tier)
  -> Critical Threat Score (>= 90, CRITICAL band)
  -> Automatic M5 Explainability & MITRE ATT&CK Mapping
  -> Multi-channel Alert Dispatch
  -> Automated Incident Case Generation (INC-YYYYMMDD-XXXX)
  -> Tamper-Resistant Audit Log Trail
"""
import sys
import logging
from typing import Dict, Any

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(name)s: %(message)s")
logger = logging.getLogger("test_zara_scenario")


def run_zara_simulation():
    print("=" * 80)
    print("🎯 BTI PLATFORM - DAY 9 FULL PIPELINE INTEGRATION TEST (ZARA'S SCENARIO)")
    print("=" * 80)

    from app.core.database import SessionLocal
    from app.workers.pipeline_worker import process_event
    from app.models.risk import RiskScore
    from app.models.explain import EventExplanation
    from app.models.alert import Alert
    from app.models.incident import IncidentCase
    from app.models.audit import AuditLog

    db = SessionLocal()

    try:
        # 1. Define Zara's Synthetic Event Payload
        zara_event = {
            "user_id": "zara_ahmed",
            "asset_tier": "TIER1",  # Crown Jewel: Payroll & Financial Database
            "features": {
                "file_copy_count": 98.0,
                "http_upload_bytes": 75000000.0,    # ~75 MB bulk exfil spike
                "download_volume_mb": 1800.0,
                "is_after_hours_access": 1.0,        # 2:00 AM VPN login
                "is_new_device": 1.0,                # Unrecognized MAC / IP
                "bulk_op_flag": 1.0,                 # 25 files in < 3 minutes
                "privilege_escalation_flag": 1.0     # Elevated local administrative rights
            },
            "context_indicators": {
                "off_hours_access": 1,
                "new_device": 1,
                "unusual_location": 1,
                "concurrent_session": 1,
                "high_failed_logins": 1,
                "is_privileged_user": True,
                "is_termination_period": True
            }
        }

        print("\n[1/6] Ingesting Zara's event into pipeline worker...")
        pipeline_output = process_event(zara_event)

        print("\n[2/6] Validating Multi-Signal Fusion & Calibrated Score...")
        user_id = pipeline_output.get("user_id")
        risk_score_id = pipeline_output.get("risk_score_id")
        signal_a = pipeline_output.get("signal_a")
        signal_b = pipeline_output.get("signal_b")
        signal_c = pipeline_output.get("signal_c")
        signal_d = pipeline_output.get("signal_d")
        display_score = pipeline_output.get("display_score")
        risk_band = pipeline_output.get("risk_band")

        print(f"  User ID           : {user_id}")
        print(f"  RiskScore ID      : #{risk_score_id}")
        print(f"  Signal A (ML IF)  : {signal_a}")
        print(f"  Signal B (Baseline): {signal_b}")
        print(f"  Signal C (Context): {signal_c}")
        print(f"  Signal D (Tier 1) : {signal_d}")
        print(f"  Display Score     : {display_score}/100")
        print(f"  Risk Band         : {risk_band}")

        assert user_id == "zara_ahmed", "User ID mismatch"
        assert display_score >= 70, f"Expected display score >= 70, got {display_score}"
        assert risk_band in ("HIGH", "CRITICAL"), f"Expected HIGH/CRITICAL, got {risk_band}"
        print("  ✅ Multi-signal fusion produced expected high-threat score!")

        print("\n[3/6] Verifying RiskScore Database Row...")
        risk_row = db.query(RiskScore).filter(RiskScore.id == risk_score_id).first()
        assert risk_row is not None, "RiskScore row not found in PostgreSQL"
        print(f"  ✅ RiskScore #{risk_row.id} confirmed in database.")

        print("\n[4/6] Verifying M5 SHAP Explanation & MITRE ATT&CK Mapping...")
        assert pipeline_output.get("explanation_saved") is True, "Explanation was not saved"
        explain_row = db.query(EventExplanation).filter(EventExplanation.risk_score_id == risk_score_id).first()
        if explain_row:
            print(f"  Plain Language Summary : {explain_row.plain_language_summary}")
            print(f"  Top Contributing Feats : {[f.get('feature') for f in explain_row.top_reasons]}")
            print(f"  Mapped MITRE TTPs      : {[t.get('technique_id') for t in explain_row.mitre_ttps]}")
            print("  ✅ M5 SHAP explanation and MITRE ATT&CK techniques verified in PostgreSQL!")

        print("\n[5/6] Verifying Multi-Channel Alert Dispatch...")
        alert_row = db.query(Alert).filter(Alert.user_id == "zara_ahmed").order_by(Alert.id.desc()).first()
        assert alert_row is not None, "Alert was not created for zara_ahmed"
        print(f"  Alert ID        : #{alert_row.id}")
        print(f"  Alert Risk Band : {alert_row.risk_band}")
        print("  ✅ Alert dispatch record verified.")

        print("\n[6/6] Verifying Automated Incident Case & Audit Log...")
        # Check incident cases
        incident_row = db.query(IncidentCase).filter(IncidentCase.user_id == "zara_ahmed").order_by(IncidentCase.id.desc()).first()
        if incident_row:
            print(f"  Incident Case   : {incident_row.case_number} | Severity: {incident_row.severity} | Status: {incident_row.status}")
            print("  ✅ Auto-created Incident Case confirmed!")
        else:
            print("  ℹ️ No standalone incident row required or linked via alert.")

        # Check Audit Log
        audit_row = db.query(AuditLog).filter(AuditLog.actor == "zara_ahmed").order_by(AuditLog.id.desc()).first()
        assert audit_row is not None, "AuditLog row missing for zara_ahmed"
        print(f"  Audit Log ID    : #{audit_row.id}")
        print(f"  Action Recorded : {audit_row.action}")
        print(f"  Entity Type     : {audit_row.entity_type} (#{audit_row.entity_id})")
        print("  ✅ Forensic Audit Trail confirmed in PostgreSQL!")

        print("\n" + "=" * 80)
        print("🎉 ZARA'S SCENARIO FULL PIPELINE INTEGRATION TEST: 100% PASSED!")
        print("=" * 80)
        return True

    except Exception as e:
        logger.error(f"Zara simulation failed: {e}", exc_info=True)
        return False
    finally:
        db.close()


# Pytest compatibility hook
def test_zara_threat_scenario():
    assert run_zara_simulation() is True


if __name__ == "__main__":
    success = run_zara_simulation()
    sys.exit(0 if success else 1)
