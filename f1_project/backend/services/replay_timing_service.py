"""Compact race timing history for replay standings."""

from functools import lru_cache
from math import isfinite
import re

import fastf1
from fastf1 import _api as fastf1_api
import pandas as pd


def parse_leader_gap(value):
    if not isinstance(value, str):
        return None
    text = value.strip().upper()
    laps = re.fullmatch(r"(\d+)\s*(?:L|LAPS?)", text)
    if laps:
        count = int(laps.group(1))
        return f"{count} vuelta" if count == 1 else f"{count} vueltas"
    seconds = re.fullmatch(r"\+?(\d+(?:\.\d+)?)", text)
    if seconds:
        return float(seconds.group(1))
    minutes = re.fullmatch(r"\+?(\d+):(\d{2}(?:\.\d+)?)", text)
    if minutes and float(minutes.group(2)) < 60:
        return int(minutes.group(1)) * 60 + float(minutes.group(2))
    return None


@lru_cache(maxsize=8)
def get_race_timing(year: int, track: str) -> dict[str, list]:
    session = fastf1.get_session(year, track, "R")
    session.load(laps=False, telemetry=False, weather=False, messages=False)
    drivers = {
        str(row.DriverNumber): row.Abbreviation.strip()
        for row in session.results.itertuples(index=False)
        if pd.notna(row.DriverNumber)
        and isinstance(row.Abbreviation, str)
        and row.Abbreviation.strip()
    }

    # FastF1 does not expose the timing stream on Session; this is the same
    # cached source it uses to assemble lap data, without loading telemetry.
    _, stream = fastf1_api.timing_data(session.api_path)
    stream = stream.sort_values(["Driver", "Time"], kind="stable")
    history = {}
    for row in stream.itertuples(index=False):
        driver = drivers.get(str(row.Driver))
        if not driver or pd.isna(row.Time):
            continue
        timestamp = row.Time.total_seconds()
        try:
            position = float(row.Position)
        except (TypeError, ValueError):
            continue
        if not isfinite(timestamp) or not isfinite(position) or position <= 0 or not position.is_integer():
            continue
        event = [timestamp, int(position), parse_leader_gap(row.GapToLeader)]
        events = history.setdefault(driver, [])
        if events and events[-1][1:] == event[1:]:
            continue
        events.append(event)

    if not history:
        raise ValueError("Race timing is unavailable")
    return history
