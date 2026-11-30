import logging

import requests
from fastapi import APIRouter, HTTPException
import services.drivers_service as drivers_service
from core.schemas import DriverProfile, DriverInfo

router = APIRouter()
logger = logging.getLogger(__name__)


@router.get(
    "/driver/profile/{driver_num}",
    tags=["Drivers"],
    response_model=DriverProfile,
    responses={
        400: {"description": "Invalid driver number"},
        404: {"description": "Driver profile not found"},
        500: {"description": "Unexpected internal error"},
        502: {"description": "OpenF1 request failed"},
        504: {"description": "OpenF1 request timed out"},
    },
)
async def get_driver_profile(driver_num: int):
    if driver_num <= 0:
        raise HTTPException(status_code=400, detail="El número de piloto debe ser positivo")
    try:
        data = drivers_service.get_driver_profile(driver_num)
    except requests.Timeout as exc:
        raise HTTPException(
            status_code=504, detail="OpenF1 ha tardado demasiado en responder"
        ) from exc
    except requests.RequestException as exc:
        raise HTTPException(
            status_code=502, detail="Error al consultar los datos del piloto en OpenF1"
        ) from exc
    except Exception as exc:
        logger.exception("Unexpected error fetching driver profile %s", driver_num)
        raise HTTPException(
            status_code=500, detail="Error interno al obtener el perfil del piloto"
        ) from exc
    if data is None:
        raise HTTPException(status_code=404, detail="No se encontraron datos para el piloto")
    return data


@router.get("/data/drivers/{year}/{event_name}/{session_type}", tags=["Drivers"], response_model=list[DriverInfo])
async def get_drivers_full_name_by_year(year: int, event_name: str, session_type: str):
    data = drivers_service.get_season_driver_full_names(year, event_name, session_type)
    if isinstance(data, dict) and "error" in data:
        raise HTTPException(status_code=400, detail=data["error"])
    return data
