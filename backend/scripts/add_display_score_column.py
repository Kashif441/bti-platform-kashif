"""
Migration script to add display_score column to risk_scores table.
Run this if you have an existing database without the display_score column.

Usage:
    cd f:\fyp project sprint work\bti-platform\backend
    python -m app.tests.add_display_score_column
"""
import sys
from pathlib import Path

# Ensure backend path is importable
BACKEND_DIR = Path("F:/fyp project sprint work/bti-platform/backend")
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from sqlalchemy import text
from app.core.database import engine

def add_display_score_column():
    """Add display_score column to risk_scores table if it doesn't exist."""
    try:
        with engine.connect() as conn:
            # Check if column exists (PostgreSQL syntax)
            result = conn.execute(text("""
                SELECT column_name 
                FROM information_schema.columns 
                WHERE table_name = 'risk_scores' AND column_name = 'display_score'
            """))
            
            if result.fetchone():
                print("✅ display_score column already exists in risk_scores table.")
                return
            
            # Add the column
            conn.execute(text("""
                ALTER TABLE risk_scores 
                ADD COLUMN display_score FLOAT
            """))
            
            # Update existing rows with calculated display_score
            conn.execute(text("""
                UPDATE risk_scores 
                SET display_score = ROUND((1 / (1 + EXP(-raw_score_r))) * 100)
                WHERE display_score IS NULL
            """))
            
            conn.commit()
            print("✅ Successfully added display_score column to risk_scores table.")
            print("   - Existing rows have been updated with calculated display_score values.")
    except Exception as e:
        print(f"❌ Error during migration: {e}")
        print("   This might be normal if the column already exists.")

if __name__ == "__main__":
    add_display_score_column()
