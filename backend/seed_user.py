from app.core.database import SessionLocal
from app.models.user import User

db = SessionLocal()
if not db.query(User).filter_by(email='analyst@bti.local').first():
    user = User(
        email='analyst@bti.local',
        hashed_password='$2b$12$EixZaYVK1fsbw1ZfbX3OXePaWxn96p36WQoeG6Lruj3vjPGga31lW',
        full_name='Test Analyst',
        role='analyst',
        is_suspended=False
    )
    db.add(user)
    db.commit()
    print("User created")
else:
    print("User already exists")
