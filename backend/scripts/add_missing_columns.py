"""
Migration script to add missing columns for real-time data flow fixes.

This script adds:
1. display_score column to risk_scores table
2. risk_score column to alerts table

Usage:
    cd f:\fyp project sprint work\bti-platform\backend
    python -m app.tests.add_missing_columns
"""
import sys
from pathlib import Path

# Ensure backend path is importable
BACKEND_DIR = Path("F:/fyp project sprint work/bti-platform/backend")
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from sqlalchemy import text
from app.core.database import engine

def add_missing_columns():
    """Add missing columns to support real-time data flow."""
    
    # 1. Add display_score to risk_scores table
    try:
        with engine.connect() as conn:
            # Check if column exists
            result = conn.execute(text("""
                SELECT column_name 
                FROM information_schema.columns 
                WHERE table_name = 'risk_scores' AND column_name = 'display_score'
            """))
            
            if not result.fetchone():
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
                print("✅ Added display_score column to risk_scores table")
            else:
                print("✅ display_score column already exists in risk_scores table")
    except Exception as e:
        print(f"⚠️ Error with risk_scores.display_score: {e}")
    
    # 2. Add risk_score to alerts table
    try:
        with engine.connect() as conn:
            # Check if column exists
            result = conn.execute(text("""
                SELECT column_name 
                FROM information_schema.columns 
                WHERE table_name = 'alerts' AND column_name = 'risk_score'
            """))
            
            if not result.fetchone():
                # Add the column
                conn.execute(text("""
                    ALTER TABLE alerts 
                    ADD COLUMN risk_score FLOAT
                """))
                
                # Update existing rows with calculated risk_score from signal_a
                conn.execute(text("""
                    UPDATE alerts 
                    SET risk_score = ROUND(signal_a * 100)
                    WHERE risk_score IS NULL
                """))
                
                conn.commit()
                print("✅ Added risk_score column to alerts table")
            else:
                print("✅ risk_score column already exists in alerts table")
    except Exception as e:
        print(f"⚠️ Error with alerts.risk_score: {e}")
    
    print("\n🎉 Migration completed!")
    print("   You can now run your simulation and see real-time data in the frontend.")

if __name__ == "__main__":
    add_missing_columns()
