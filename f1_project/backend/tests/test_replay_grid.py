from unittest.mock import Mock

import pandas as pd
import pytest

from api.routes import replay
from services import replay_grid_service


@pytest.fixture(autouse=True)
def clear_grid_cache():
    replay_grid_service.get_starting_grid.cache_clear()
    yield
    replay_grid_service.get_starting_grid.cache_clear()


def test_starting_grid_uses_race_results_without_loading_telemetry(monkeypatch):
    session = Mock()
    session.results = pd.DataFrame([
        {"Abbreviation": "AAA", "GridPosition": 1.0},
        {"Abbreviation": "BBB", "GridPosition": 20.0},
        {"Abbreviation": "PIT", "GridPosition": 0},
        {"Abbreviation": "UNK", "GridPosition": float("nan")},
        {"Abbreviation": "BAD", "GridPosition": 1.5},
    ])
    get_session = Mock(return_value=session)
    monkeypatch.setattr(replay_grid_service.fastf1, "get_session", get_session)

    assert replay_grid_service.get_starting_grid(2024, "Test Grand Prix") == {"AAA": 1, "BBB": 20}
    assert replay_grid_service.get_starting_grid(2024, "Test Grand Prix") == {"AAA": 1, "BBB": 20}
    get_session.assert_called_once_with(2024, "Test Grand Prix", "R")
    session.load.assert_called_once_with(laps=False, telemetry=False, weather=False, messages=False)


def test_empty_grid_is_not_cached(monkeypatch):
    session = Mock()
    session.results = pd.DataFrame([{"Abbreviation": "AAA", "GridPosition": 0}])
    get_session = Mock(return_value=session)
    monkeypatch.setattr(replay_grid_service.fastf1, "get_session", get_session)

    for _ in range(2):
        with pytest.raises(ValueError):
            replay_grid_service.get_starting_grid(2024, "Test")
    assert get_session.call_count == 2


@pytest.mark.anyio
async def test_replay_grid_endpoint_returns_positions(client, monkeypatch):
    get_grid = Mock(return_value={"AAA": 1, "BBB": 2})
    monkeypatch.setattr(replay, "get_starting_grid", get_grid)
    response = await client.get("/service/replay/2024/Test%20Grand%20Prix/grid")
    assert response.status_code == 200
    assert response.json() == {"grid_positions": {"AAA": 1, "BBB": 2}}
    get_grid.assert_called_once_with(2024, "Test Grand Prix")


@pytest.mark.anyio
async def test_replay_grid_endpoint_reports_unavailable_without_internal_details(client, monkeypatch):
    monkeypatch.setattr(replay, "get_starting_grid", Mock(side_effect=RuntimeError("private detail")))
    response = await client.get("/service/replay/2024/Test/grid")
    assert response.status_code == 503
    assert response.json() == {"detail": "No se pudo obtener la parrilla de salida"}
