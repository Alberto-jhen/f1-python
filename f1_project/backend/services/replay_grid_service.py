"""Starting-grid metadata for cached and newly ingested race replays."""

from functools import lru_cache
from math import isfinite

import fastf1


@lru_cache(maxsize=32)
def get_starting_grid(year: int, track: str) -> dict[str, int]:
    session = fastf1.get_session(year, track, "R")
    session.load(laps=False, telemetry=False, weather=False, messages=False)

    grid = {}
    for row in session.results.itertuples(index=False):
        abbreviation = getattr(row, "Abbreviation", None)
        position = getattr(row, "GridPosition", None)
        if not isinstance(abbreviation, str) or not abbreviation.strip():
            continue
        try:
            numeric_position = float(position)
        except (TypeError, ValueError):
            continue
        if not isfinite(numeric_position) or numeric_position <= 0 or not numeric_position.is_integer():
            continue
        grid[abbreviation.strip()] = int(numeric_position)

    if not grid:
        raise ValueError("Starting grid is unavailable")
    return grid
