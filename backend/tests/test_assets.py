import pytest
from app.services.asset_service import calculate_d_score

def test_calculate_d_score():
    assert calculate_d_score(1) == 1.0
    assert calculate_d_score(2) == 0.7
    assert calculate_d_score(3) == 0.4
    assert calculate_d_score(4) == 0.1
    assert calculate_d_score(99) == 0.4  # fallback
