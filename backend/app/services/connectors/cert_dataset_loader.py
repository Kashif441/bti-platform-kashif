import pandas as pd
from datetime import datetime
from sqlalchemy.orm import Session
from app.core.database import SessionLocal
from app.models.event import RawEvent, NormalizedEvent
from app.models.user import User

def parse_cert_csv(file_path: str, source_type: str, db: Session):
    try:
        df = pd.read_csv(file_path)
        print(f"Loading {len(df)} records from {file_path}")
        
        users = {u.email: u.id for u in db.query(User).all()}

        for index, row in df.iterrows():
            payload = row.to_dict()
            user_email = payload.get("user")
            user_id = users.get(user_email)
            
            if not user_id:
                # Optionally create user or skip
                continue
                
            raw_event = RawEvent(
                source="cert_dataset",
                payload=payload
            )
            db.add(raw_event)
            db.flush()

            # Normalization logic
            event_type = payload.get("activity", source_type)
            resource_identifier = payload.get("filename") or payload.get("pc")
            
            try:
                event_time = datetime.strptime(payload.get("date"), "%m/%d/%Y %H:%M:%S")
            except Exception:
                event_time = datetime.utcnow()

            norm_event = NormalizedEvent(
                raw_event_id=raw_event.id,
                user_id=user_id,
                event_type=event_type,
                resource_identifier=resource_identifier,
                asset_tier=3, # Default tier
                event_time=event_time,
                metadata_={k: v for k, v in payload.items() if k not in ["user", "date", "activity", "pc", "filename"]}
            )
            db.add(norm_event)
            
            if index % 1000 == 0:
                db.commit()

        db.commit()
        print(f"Completed loading {file_path}")
    except Exception as e:
        print(f"Error loading CERT dataset: {e}")
        db.rollback()

def load_cert_datasets(base_path: str):
    db: Session = SessionLocal()
    try:
        # Expected files in CERT dataset
        files = [
            (f"{base_path}/logon.csv", "logon"),
            (f"{base_path}/file.csv", "file"),
            (f"{base_path}/http.csv", "http"),
            (f"{base_path}/device.csv", "device"),
            (f"{base_path}/email.csv", "email")
        ]
        
        for file_path, source_type in files:
            parse_cert_csv(file_path, source_type, db)
    finally:
        db.close()
