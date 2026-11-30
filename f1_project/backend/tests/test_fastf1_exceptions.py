from unittest.mock import Mock

import fastf1
import pytest
from fastf1.exceptions import InvalidSessionError, NoLapDataError

from graphics import plots


@pytest.mark.parametrize(
    "plot_function,args",
    [
        (plots.get_laps_driver_scatterplot, (2024, "Monaco", "R", "VER")),
        (plots.get_lap_time_distributions_violin, (2024, "Monaco", "R", 5)),
        (plots.get_qualifying_results_overview, (2024, "Monaco")),
        (plots.get_driver_laps_data, (2024, "Monaco", "R", "VER")),
    ],
)
@pytest.mark.parametrize("error_type", [InvalidSessionError, NoLapDataError])
@pytest.mark.parametrize("error_during", ["get_session", "load"])
def test_plots_handle_fastf1_session_errors(
    monkeypatch, plot_function, args, error_type, error_during
):
    error = error_type()
    if error_during == "get_session":
        get_session = Mock(side_effect=error)
    else:
        get_session = Mock(return_value=Mock(load=Mock(side_effect=error)))
    monkeypatch.setattr(plots.fastf1, "get_session", get_session)

    assert plot_function(*args) == (None, str(error))


@pytest.mark.anyio
@pytest.mark.parametrize("error_type", [InvalidSessionError, NoLapDataError])
async def test_degradation_endpoint_handles_fastf1_session_errors(
    client, monkeypatch, error_type
):
    error = error_type()
    monkeypatch.setattr(fastf1, "get_session", Mock(side_effect=error))

    response = await client.get("/predict/degradation/2024/Monaco/VER")

    assert response.status_code == 400
    assert response.json()["detail"] == f"fastf1 error: {error}"


def test_training_script_uses_fastf1_public_exceptions(monkeypatch):
    monkeypatch.setattr(fastf1.Cache, "enable_cache", Mock())

    from scripts import train_degradation_model

    assert train_degradation_model.InvalidSessionError is InvalidSessionError
    assert train_degradation_model.NoLapDataError is NoLapDataError
