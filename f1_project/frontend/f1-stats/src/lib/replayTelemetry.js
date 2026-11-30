const MAX_SAMPLE_GAP_SECONDS = 5;
const GRID_SPACING_METRES = 10;
const STANDINGS_THRESHOLD_METRES = 15;
const TIMING_GAP_STALE_SECONDS = 5;
const TIMING_GAP_EXPIRY_SECONDS = 15;

export function indexTiming(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    const result = {};
    for (const [driver, events] of Object.entries(raw)) {
        if (!driver || !Array.isArray(events)) continue;
        const valid = events.filter((event) =>
            Array.isArray(event) && Number.isFinite(event[0]) && event[0] >= 0
            && Number.isInteger(event[1]) && event[1] > 0
            && (event[2] === null || (Number.isFinite(event[2]) && event[2] >= 0)
                || typeof event[2] === 'string')
        ).sort((a, b) => a[0] - b[0]);
        if (!valid.length) continue;
        let lastGap;
        let gapChangedAt = null;
        let previousPosition = null;
        let leaderSince = null;
        result[driver] = valid.map(([timestamp, position, gap]) => {
            if (gap !== lastGap) {
                gapChangedAt = timestamp;
                lastGap = gap;
            }
            if (position === 1 && previousPosition !== 1) leaderSince = timestamp;
            if (position !== 1) leaderSince = null;
            previousPosition = position;
            return [timestamp, position, gap, gapChangedAt, leaderSince];
        });
    }
    return result;
}

export function findTimingAt(events, time) {
    let low = 0;
    let high = events?.length || 0;
    while (low < high) {
        const middle = Math.floor((low + high) / 2);
        if (events[middle][0] <= time) low = middle + 1;
        else high = middle;
    }
    return low ? events[low - 1] : null;
}

export function getTimingStandings(cars, timing, time) {
    const byDriver = new Map(Object.entries(timing).map(([driver, events]) =>
        [driver, findTimingAt(events, time)]
    ));
    const leaders = [...byDriver.entries()].filter(([, event]) => event?.[1] === 1);
    const leader = leaders.length === 1 ? leaders[0] : null;
    const entries = cars.map(({ driver }) => ({ driver, event: byDriver.get(driver) }));
    const counts = new Map();
    for (const { event } of entries) {
        if (event) counts.set(event[1], (counts.get(event[1]) || 0) + 1);
    }
    return entries
        .sort((a, b) => (a.event?.[1] ?? Infinity) - (b.event?.[1] ?? Infinity))
        .map(({ driver, event }) => {
            const position = event && counts.get(event[1]) === 1
                && (event[1] !== 1 || leader?.[0] === driver) ? event[1] : null;
            const gapAge = event && Number.isFinite(event[3]) ? time - event[3] : Infinity;
            const hasCurrentReference = leader && event && Number.isFinite(event[3])
                && Number.isFinite(leader[1][4]) && event[3] >= leader[1][4];
            const gap = position === 1 && leader?.[0] === driver ? 0
                : position === null || !hasCurrentReference
                    || (typeof event[2] === 'number' && gapAge > TIMING_GAP_EXPIRY_SECONDS)
                    ? null : event[2];
            return {
                driver, position, gap,
                gapStale: position !== 1 && typeof gap === 'number' && gapAge > TIMING_GAP_STALE_SECONDS,
            };
        });
}

export function orderEstimatedCars(cars, previousOrder = []) {
    const known = cars.filter((car) => Number.isFinite(car.distance));
    const byDriver = new Map(known.map((car) => [car.driver, car]));
    const ordered = previousOrder.flatMap((driver) => {
        const car = byDriver.get(driver);
        if (!car) return [];
        byDriver.delete(driver);
        return [car];
    });
    ordered.push(...[...byDriver.values()].sort((a, b) => b.distance - a.distance));
    for (let i = 1; i < ordered.length; i++) {
        let index = i;
        while (index > 0 && ordered[index].distance > ordered[index - 1].distance + STANDINGS_THRESHOLD_METRES) {
            [ordered[index - 1], ordered[index]] = [ordered[index], ordered[index - 1]];
            index--;
        }
    }
    return ordered.concat(cars.filter((car) => !Number.isFinite(car.distance)));
}

export function gridDistanceOffset(position) {
    return Number.isInteger(position) && position > 0 ? (position - 1) * GRID_SPACING_METRES : null;
}

export function adjustedDistance(distance, position) {
    const offset = gridDistanceOffset(position);
    return Number.isFinite(distance) && offset !== null ? distance - offset : null;
}

export function findSampleIndex(samples, time) {
    let low = 0;
    let high = samples.length;

    while (low < high) {
        const middle = Math.floor((low + high) / 2);
        if (samples[middle].timestamp <= time) low = middle + 1;
        else high = middle;
    }

    return low - 1;
}

export function indexTelemetry(rows) {
    const drivers = {};

    for (const row of rows) {
        if (!row.driver || !Number.isFinite(row.timestamp)) continue;
        (drivers[row.driver] ||= []).push(row);
    }

    for (const samples of Object.values(drivers)) {
        samples.sort((a, b) => a.timestamp - b.timestamp);
    }

    return drivers;
}

export function indexDistanceSegments(samples) {
    const segments = [];
    let start = null;
    for (let i = 0; i < samples.length; i++) {
        const point = samples[i];
        const previous = samples[i - 1];
        if (!Number.isFinite(point.distance)) {
            if (start !== null) segments.push({ start, end: i - 1 });
            start = null;
        } else if (start === null) {
            start = i;
        } else if (point.distance < previous.distance || point.timestamp <= previous.timestamp
            || point.timestamp - previous.timestamp > MAX_SAMPLE_GAP_SECONDS) {
            segments.push({ start, end: i - 1 });
            start = i;
        }
    }
    if (start !== null) segments.push({ start, end: samples.length - 1 });
    return segments;
}

export function includeAdjacentSamples(chunk, previousChunk, nextChunk) {
    if (!chunk) return null;
    const byDriver = {};
    for (const [driver, samples] of Object.entries(chunk.byDriver)) {
        const before = previousChunk?.byDriver[driver]?.at(-1);
        const after = nextChunk?.byDriver[driver]?.[0];
        const prefix = before && before.timestamp < samples[0].timestamp
            && samples[0].timestamp - before.timestamp <= MAX_SAMPLE_GAP_SECONDS ? [before] : [];
        const suffix = after && after.timestamp > samples[samples.length - 1].timestamp
            && after.timestamp - samples[samples.length - 1].timestamp <= MAX_SAMPLE_GAP_SECONDS ? [after] : [];
        byDriver[driver] = prefix.length || suffix.length ? [...prefix, ...samples, ...suffix] : samples;
    }
    return { ...chunk, byDriver };
}

export function interpolateSample(samples, time) {
    if (!samples.length || time < samples[0].timestamp || time > samples[samples.length - 1].timestamp) {
        return null;
    }

    const index = findSampleIndex(samples, time);
    const current = samples[index];
    const next = samples[index + 1];

    if (!next || current.timestamp === time) return current;

    const interval = next.timestamp - current.timestamp;
    if (interval <= 0 || interval > MAX_SAMPLE_GAP_SECONDS) return null;

    const ratio = (time - current.timestamp) / interval;
    const interpolate = (key) => (
        Number.isFinite(current[key]) && Number.isFinite(next[key])
            ? current[key] + (next[key] - current[key]) * ratio
            : null
    );

    return {
        ...current,
        timestamp: time,
        x: interpolate('x'),
        y: interpolate('y'),
        distance: interpolate('distance'),
        speed: interpolate('speed'),
        rpm: interpolate('rpm'),
        throttle: interpolate('throttle'),
    };
}

export function estimateGapToLeader(leaderSamples, leaderIndex, driverDistance, currentTime, start = 0, end = leaderSamples.length - 1) {
    if (leaderIndex < start || !Number.isFinite(driverDistance)) return null;

    const firstDistance = leaderSamples[start]?.distance;
    const nextIndex = Math.min(leaderIndex + 1, end);
    const latestDistance = leaderSamples[nextIndex]?.distance ?? leaderSamples[leaderIndex]?.distance;
    if (!Number.isFinite(firstDistance) || !Number.isFinite(latestDistance)
        || driverDistance < firstDistance || driverDistance > latestDistance) return null;

    let low = start;
    let high = nextIndex;
    while (low < high) {
        const middle = Math.floor((low + high) / 2);
        const distance = leaderSamples[middle].distance;
        if (!Number.isFinite(distance)) return null;
        if (distance < driverDistance) low = middle + 1;
        else high = middle;
    }

    const next = leaderSamples[low];
    const previous = low > start ? leaderSamples[low - 1] : null;
    if (!previous) return currentTime >= next.timestamp ? currentTime - next.timestamp : null;
    const distanceDelta = next.distance - previous.distance;
    const timeDelta = next.timestamp - previous.timestamp;
    if (!Number.isFinite(distanceDelta) || distanceDelta <= 0 || timeDelta <= 0 || timeDelta > MAX_SAMPLE_GAP_SECONDS) {
        return null;
    }

    const ratio = (driverDistance - previous.distance) / distanceDelta;
    if (ratio < 0 || ratio > 1) return null;
    const crossingTime = previous.timestamp + timeDelta * ratio;
    return crossingTime <= currentTime ? currentTime - crossingTime : null;
}

export function estimateGapAcrossChunks(chunks, driver, targetDistance, currentTime) {
    if (!Number.isFinite(targetDistance)) return null;
    for (const chunk of chunks) {
        const samples = chunk?.byDriver[driver];
        if (!samples?.length) continue;
        const currentIndex = findSampleIndex(samples, currentTime);
        const segments = chunk.distanceSegments?.[driver] || indexDistanceSegments(samples);
        for (let i = segments.length - 1; i >= 0; i--) {
            const { start, end } = segments[i];
            if (currentIndex < start) continue;
            const gap = estimateGapToLeader(samples, Math.min(currentIndex, end), targetDistance, currentTime, start, end);
            if (gap !== null) return gap;
        }
    }
    return null;
}

export function getDrsState(value) {
    if (value === 0 || value === 1) return 'Cerrado';
    if (value === 8) return 'Disponible';
    if (value === 10 || value === 12 || value === 14) return 'Abierto';
    return null;
}

export function getChunkIndex(time, startTime, endTime, chunkSize) {
    const lastIndex = Math.max(0, Math.ceil((endTime - startTime) / chunkSize) - 1);
    return Math.min(lastIndex, Math.max(0, Math.floor((time - startTime) / chunkSize)));
}
