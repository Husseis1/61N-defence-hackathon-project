from datetime import datetime, timezone

from app.data import AOIS
from app.services.satellites import current_positions, overpasses


def test_satellite_positions_are_generated():
    positions = current_positions(datetime(2026, 5, 15, tzinfo=timezone.utc))
    assert len(positions) == 2
    assert all(position.altitude_km >= 0 for position in positions)


def test_overpasses_have_windows():
    windows = overpasses(AOIS["lapland"], datetime(2026, 5, 15, tzinfo=timezone.utc))
    assert len(windows) == 2
    assert all(window.end > window.start for window in windows)
