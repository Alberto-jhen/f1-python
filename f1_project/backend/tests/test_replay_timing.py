from unittest.mock import Mock

import pandas as pd
import pytest

from api.routes import replay
from services import replay_timing_service as timing


@pytest.fixture(autouse=True)
def clear_timing_cache():
    timing.get_race_timing.cache_clear()
    yield
    timing.get_race_timing.cache_clear()


@pytest.mark.parametrize(
    "raw,expected",
    [
        ("+12.345", 12.345),
        ("1:23.456", 83.456),
        ("1 L", "1 vuelta"),
        ("2L", "2 vueltas"),
        ("3 LAPS", "3 vueltas"),
        ("LAP 10", None),
        ("+1:70.0", None),
        ("OUT", None),
        (None, None),
    ],
)
def test_parse_leader_gap(raw, expected):
    assert timing.parse_leader_gap(raw) == expected


def test_timing_history_is_compact_ordered_and_cached(monkeypatch):
    session = Mock()
    session.api_path = "test/path"
    session.results = pd.DataFrame([
        {"DriverNumber": "16", "Abbreviation": "AAA"},
        {"DriverNumber": "2", "Abbreviation": "BBB"},
    ])
    stream = pd.DataFrame([
        {"Time": pd.Timedelta(seconds=3), "Driver": "16", "Position": 2, "GapToLeader": "+4.2"},
        {"Time": pd.Timedelta(seconds=1), "Driver": "16", "Position": 1, "GapToLeader": "LAP 1"},
        {"Time": pd.Timedelta(seconds=2), "Driver": "16", "Position": 1, "GapToLeader": "LAP 1"},
        {"Time": pd.Timedelta(seconds=4), "Driver": "2", "Position": 3, "GapToLeader": "1 L"},
        {"Time": pd.Timedelta(seconds=5), "Driver": "2", "Position": 0, "GapToLeader": "+2"},
        {"Time": pd.NaT, "Driver": "2", "Position": 1, "GapToLeader": "+2"},
        {"Time": pd.Timedelta(seconds=5), "Driver": "99", "Position": 2, "GapToLeader": "+2"},
    ])
    get_session = Mock(return_value=session)
    get_stream = Mock(return_value=(pd.DataFrame(), stream))
    monkeypatch.setattr(timing.fastf1, "get_session", get_session)
    monkeypatch.setattr(timing.fastf1_api, "timing_data", get_stream)

    expected = {"AAA": [[1.0, 1, None], [3.0, 2, 4.2]], "BBB": [[4.0, 3, "1 vuelta"]]}
    assert timing.get_race_timing(2024, "Test") == expected
    assert timing.get_race_timing(2024, "Test") == expected
    get_session.assert_called_once_with(2024, "Test", "R")
    get_stream.assert_called_once_with("test/path")
    session.load.assert_called_once_with(laps=False, telemetry=False, weather=False, messages=False)


def test_empty_timing_is_not_cached(monkeypatch):
    session = Mock()
    session.results = pd.DataFrame([{"DriverNumber": "16", "Abbreviation": "AAA"}])
    empty = pd.DataFrame(columns=["Driver", "Time", "Position", "GapToLeader"])
    get_session = Mock(return_value=session)
    monkeypatch.setattr(timing.fastf1, "get_session", get_session)
    monkeypatch.setattr(timing.fastf1_api, "timing_data", Mock(return_value=(pd.DataFrame(), empty)))
    for _ in range(2):
        with pytest.raises(ValueError):
            timing.get_race_timing(2024, "Test")
    assert get_session.call_count == 2


@pytest.mark.anyio
async def test_timing_endpoint_returns_events(client, monkeypatch):
    monkeypatch.setattr(replay, "get_race_timing", Mock(return_value={"AAA": [[1, 1, None]]}))
    response = await client.get("/service/replay/2024/Test%20Grand%20Prix/timing")
    assert response.status_code == 200
    assert response.json() == {"timing": {"AAA": [[1, 1, None]]}}


@pytest.mark.anyio
async def test_timing_endpoint_hides_internal_errors(client, monkeypatch):
    monkeypatch.setattr(replay, "get_race_timing", Mock(side_effect=RuntimeError("private detail")))
    response = await client.get("/service/replay/2024/Test/timing")
    assert response.status_code == 503
    assert response.json() == {"detail": "No se pudo obtener el cronometraje"}
