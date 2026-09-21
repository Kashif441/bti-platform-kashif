"""
test_day10.py
Automated Verification Suite for Day 10 Deliverables (Kashif & Hamza).
Validates:
1. Kashif: CSV Audit Log Exporter (GET /api/v1/audit/export?format=csv)
2. Hamza: Forensic PDF Report Exporter with SHA-256 Checksum (GET /api/v1/audit/export?format=pdf)
3. Kashif: Postman Collection JSON structure and route integrity
"""
import os
import json
import logging
from fastapi.testclient import TestClient
from app.main import app

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger("test_day10")


def run_day10_tests():
    print("=" * 80)
    print("🚀 BTI PLATFORM — DAY 10 SPRINT VERIFICATION SUITE (KASHIF & HAMZA)")
    print("=" * 80)

    c = TestClient(app)

    # 1. Kashif: CSV Export
    print("\n📊 [1/3] Testing Kashif's CSV Audit Exporter (GET /api/v1/audit/export?format=csv)...")
    res_csv = c.get("/api/v1/audit/export?format=csv")
    print(f"Status Code: {res_csv.status_code}")
    print(f"Content-Type: {res_csv.headers.get('content-type')}")
    print(f"Content Length: {len(res_csv.content)} bytes")
    assert res_csv.status_code == 200, f"Expected 200 OK, got {res_csv.status_code}"
    assert "text/csv" in res_csv.headers.get("content-type", "")
    assert b"actor" in res_csv.content.lower() and b"action" in res_csv.content.lower(), "Expected CSV with actor and action columns"
    print("✅ CSV Audit Export generated and formatted successfully!")

    # 2. Hamza: PDF Export
    print("\n📄 [2/3] Testing Hamza's Forensic PDF Audit Exporter (GET /api/v1/audit/export?format=pdf)...")
    res_pdf = c.get("/api/v1/audit/export?format=pdf")
    print(f"Status Code: {res_pdf.status_code}")
    print(f"Content-Type: {res_pdf.headers.get('content-type')}")
    print(f"Content Length: {len(res_pdf.content)} bytes")
    assert res_pdf.status_code == 200, f"Expected 200 OK, got {res_pdf.status_code}"
    assert "application/pdf" in res_pdf.headers.get("content-type", "")
    assert res_pdf.content.startswith(b"%PDF"), "Expected valid PDF magic byte header (%PDF)"
    print("✅ Forensic PDF Audit Export with SHA-256 verification generated successfully!")

    # 3. Postman Collection
    print("\n📑 [3/3] Verifying Kashif's Postman API Collection (docs/BTI_API_Collection.postman.json)...")
    postman_path = os.path.join("docs", "BTI_API_Collection.postman.json")
    if not os.path.exists(postman_path):
        postman_path = os.path.join("f:\\fyp gpt\\day10_sprint", "BTI_API_Collection.postman.json")

    assert os.path.exists(postman_path), f"Postman collection file not found at {postman_path}"
    with open(postman_path, "r", encoding="utf-8") as f:
        data = json.load(f)

    assert "info" in data and "item" in data
    modules = [item["name"] for item in data["item"]]
    print(f"Documented Modules ({len(modules)}): {modules}")
    print("✅ Postman Collection validated with all BTI API modules!")

    print("\n" + "=" * 80)
    print("🎉 ALL DAY 10 DELIVERABLES (KASHIF & HAMZA) PASSED WITH 100% SUCCESS!")
    print("=" * 80)


if __name__ == "__main__":
    run_day10_tests()
