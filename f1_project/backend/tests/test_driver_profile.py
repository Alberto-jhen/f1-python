from unittest.mock import Mock

import pytest
import requests

from services import drivers_service


@pytest.fixture
def openf1_response(monkeypatch):
    response = Mock()
    monkeypatch.setattr(drivers_service.requests, "get", Mock(return_value=response))
    return response


@pytest.mark.anyio
async def test_driver_profile_returns_200(client, openf1_response):
    openf1_response.json.return_value = [{
        "full_name": "Lewis Hamilton",
        "name_acronym": "HAM",
        "team_name": "Ferrari",
        "team_colour": "DC0000",
        "country_code": "GBR",
        "headshot_url": None,
    }]

    response = await client.get("/driver/profile/44")

    assert response.status_code == 200
    assert response.json() == {
        "name": "Lewis Hamilton",
        "acronym": "HAM",
        "team": "Ferrari",
        "team_color": "#DC0000",
        "country": "GBR",
        "image": None,
    }
    openf1_response.raise_for_status.assert_called_once_with()


@pytest.mark.anyio
async def test_driver_profile_returns_400_for_nonpositive_number(client, openf1_response):
    response = await client.get("/driver/profile/0")

    assert response.status_code == 400
    assert response.json() == {"detail": "El número de piloto debe ser positivo"}
    drivers_service.requests.get.assert_not_called()


@pytest.mark.anyio
async def test_driver_profile_returns_404_when_no_records_exist(client, openf1_response):
    openf1_response.json.return_value = []

    response = await client.get("/driver/profile/999")

    assert response.status_code == 404
    assert response.json() == {"detail": "No se encontraron datos para el piloto"}


@pytest.mark.anyio
async def test_driver_profile_returns_500_for_unexpected_errors(client, monkeypatch):
    get_profile = Mock(side_effect=RuntimeError("Private implementation details"))
    monkeypatch.setattr(drivers_service, "get_driver_profile", get_profile)

    response = await client.get("/driver/profile/44")

    assert response.status_code == 500
    assert response.json() == {"detail": "Error interno al obtener el perfil del piloto"}
    assert "Private implementation details" not in response.text


@pytest.mark.anyio
async def test_driver_profile_returns_502_when_openf1_fails(client, openf1_response):
    openf1_response.raise_for_status.side_effect = requests.HTTPError("OpenF1 failure")

    response = await client.get("/driver/profile/44")

    assert response.status_code == 502
    assert response.json() == {"detail": "Error al consultar los datos del piloto en OpenF1"}
    openf1_response.json.assert_not_called()


@pytest.mark.anyio
async def test_driver_profile_returns_504_when_openf1_times_out(client, monkeypatch):
    monkeypatch.setattr(
        drivers_service.requests, "get", Mock(side_effect=requests.Timeout())
    )

    response = await client.get("/driver/profile/44")

    assert response.status_code == 504
    assert response.json() == {"detail": "OpenF1 ha tardado demasiado en responder"}


@pytest.mark.anyio
async def test_driver_profile_returns_422_for_nonnumeric_number(client, openf1_response):
    response = await client.get("/driver/profile/hamilton")

    assert response.status_code == 422
    drivers_service.requests.get.assert_not_called()


@pytest.mark.anyio
async def test_driver_profile_returns_502_for_invalid_upstream_shape(client, openf1_response):
    openf1_response.json.return_value = {"error": "Upstream error"}

    response = await client.get("/driver/profile/44")

    assert response.status_code == 502


@pytest.mark.anyio
async def test_driver_profile_returns_502_for_invalid_upstream_json(client, openf1_response):
    openf1_response.json.side_effect = requests.exceptions.JSONDecodeError("Invalid", "", 0)

    response = await client.get("/driver/profile/44")

    assert response.status_code == 502
