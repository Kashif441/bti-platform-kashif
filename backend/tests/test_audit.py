"""M7 API integration tests (/api/v1/audit)."""
import csv
import io
from datetime import datetime, timedelta, timezone

from app.services.audit_service import write_audit


def _seed(db, n=5):
    base = datetime(2026, 9, 1, 12, 0, tzinfo=timezone.utc)
    for i in range(n):
        write_audit(db, "system:test", "flagged" if i % 2 == 0 else "login",
                    "user" if i < 3 else "alert", i + 1, {"i": i}, created_at=base + timedelta(days=i))


def test_post_log_creates_record(client):
    r = client.post("/api/v1/audit/log", json={
        "actor": "system:isolation_forest", "action": "flagged",
        "entity_type": "user", "entity_id": 45, "detail": {"risk_score": 0.96}})
    assert r.status_code == 201
    body = r.json()
    assert body["id"] > 0 and body["entity_id"] == "45" and body["detail"] == {"risk_score": 0.96}


def test_post_log_validates_payload(client):
    assert client.post("/api/v1/audit/log", json={"actor": "x"}).status_code == 422


def test_list_paginates(client, db_session):
    _seed(db_session, 5)
    r = client.get("/api/v1/audit", params={"page": 1, "page_size": 2})
    body = r.json()
    assert r.status_code == 200
    assert body["total"] == 5 and body["pages"] == 3 and len(body["items"]) == 2
    assert body["items"][0]["entity_id"] == "5"           # newest first
    page3 = client.get("/api/v1/audit", params={"page": 3, "page_size": 2}).json()
    assert len(page3["items"]) == 1


def test_list_filters_entity_type_and_id(client, db_session):
    _seed(db_session, 5)
    assert client.get("/api/v1/audit", params={"entity_type": "alert"}).json()["total"] == 2
    body = client.get("/api/v1/audit", params={"entity_type": "user", "entity_id": 2}).json()
    assert body["total"] == 1 and body["items"][0]["entity_id"] == "2"


def test_list_filters_date_range_inclusive_days(client, db_session):
    _seed(db_session, 5)   # 2026-09-01 .. 2026-09-05 at 12:00 UTC
    body = client.get("/api/v1/audit", params={"from": "2026-09-02", "to": "2026-09-03"}).json()
    assert body["total"] == 2           # both 2nd and 3rd are included (date-only `to` = whole day)


def test_list_rejects_bad_date_and_page_size(client):
    assert client.get("/api/v1/audit", params={"from": "not-a-date"}).status_code == 422
    assert client.get("/api/v1/audit", params={"page_size": 1000}).status_code == 422


def test_get_single_record_and_404(client, db_session):
    rec = write_audit(db_session, "system:test", "x", "user", 1)
    assert client.get(f"/api/v1/audit/{rec.id}").json()["id"] == rec.id
    assert client.get("/api/v1/audit/999999").status_code == 404


def test_export_csv(client, db_session):
    _seed(db_session, 3)
    write_audit(db_session, "=cmd|calc", "x", "user", 1)     # formula-injection attempt
    r = client.get("/api/v1/audit/export", params={"format": "csv"})
    assert r.status_code == 200
    assert r.headers["content-type"].startswith("text/csv")
    assert "attachment" in r.headers["content-disposition"]
    rows = list(csv.DictReader(io.StringIO(r.text)))
    assert len(rows) == 4
    assert rows[0]["action"] == "flagged"
    assert any(row["actor"] == "'=cmd|calc" for row in rows)   # neutralised


def test_export_csv_respects_filters(client, db_session):
    _seed(db_session, 5)
    r = client.get("/api/v1/audit/export", params={"format": "csv", "entity_type": "alert"})
    assert len(list(csv.DictReader(io.StringIO(r.text)))) == 2


def test_export_pdf(client, db_session):
    _seed(db_session, 3)
    r = client.get("/api/v1/audit/export", params={"format": "pdf", "from": "2026-09-01", "to": "2026-09-10"})
    assert r.status_code == 200
    assert r.headers["content-type"] == "application/pdf"
    assert r.content.startswith(b"%PDF")


def test_export_pdf_empty_range_still_renders(client):
    r = client.get("/api/v1/audit/export", params={"format": "pdf"})
    assert r.status_code == 200 and r.content.startswith(b"%PDF")


def test_export_rejects_unknown_format(client):
    assert client.get("/api/v1/audit/export", params={"format": "xml"}).status_code == 422


def test_export_route_not_shadowed_by_record_id(client):
    # If /{record_id} were registered first this would 422 (int parse), not return a file.
    assert client.get("/api/v1/audit/export").status_code == 200


def test_no_update_or_delete_routes(client, db_session):
    rec = write_audit(db_session, "system:test", "x", "user", 1)
    assert client.delete(f"/api/v1/audit/{rec.id}").status_code == 405
    assert client.put(f"/api/v1/audit/{rec.id}", json={}).status_code == 405
    assert client.patch(f"/api/v1/audit/{rec.id}", json={}).status_code == 405
