import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { adjustedDistance, findSampleIndex, getTimingStandings, gridDistanceOffset, interpolateSample, orderEstimatedCars } from '@/lib/replayTelemetry';

const WIDTH = 1200;
const HEIGHT = 800;
const UI_UPDATE_MS = 80;
const STANDINGS_UPDATE_MS = 400;

function createTrackLayer(chunk) {
    if (!chunk) return null;
    const { minX, maxX, minY, maxY } = chunk.bounds;
    if (!Number.isFinite(minX)) return null;

    const trackWidth = maxX - minX;
    const trackHeight = maxY - minY;
    const scale = Math.min((WIDTH - 80) / (trackWidth || 1), (HEIGHT - 80) / (trackHeight || 1));
    const offsetX = (WIDTH - trackWidth * scale) / 2;
    const offsetY = (HEIGHT - trackHeight * scale) / 2;
    const coordinates = (x, y) => ({
        x: (x - minX) * scale + offsetX,
        y: (maxY - y) * scale + offsetY,
    });

    const canvas = document.createElement('canvas');
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#09090b';
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.beginPath();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.15)';
    ctx.lineWidth = 12;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    let previous = null;
    for (const point of chunk.samples) {
        if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
        const position = coordinates(point.x, point.y);
        if (!previous || point.timestamp - previous.timestamp > 5) ctx.moveTo(position.x, position.y);
        else ctx.lineTo(position.x, position.y);
        previous = point;
    }
    ctx.stroke();
    return { canvas, coordinates };
}

function currentDistance(samples, time, sample) {
    if (!Number.isFinite(sample.distance)) return null;
    const index = findSampleIndex(samples, time);
    const current = samples[index];
    const previous = samples[index - 1];
    const next = samples[index + 1];
    if (current.timestamp === time && previous && time - previous.timestamp <= 5
        && Number.isFinite(previous.distance) && current.distance < previous.distance) return null;
    if (current.timestamp < time && next && Number.isFinite(next.distance)
        && next.distance < current.distance) return null;
    return sample.distance;
}

function getEstimatedStandings(cars, previousOrder) {
    const ordered = orderEstimatedCars(cars, previousOrder);
    const leader = ordered[0];
    if (!leader || !Number.isFinite(leader.distance)) {
        return ordered.map(({ driver, gridKnown }) => ({ driver, position: null, gap: null, gridKnown }));
    }

    return ordered.map(({ driver, distance, gridKnown }, index) => ({
        driver,
        gridKnown,
        position: Number.isFinite(distance) ? index + 1 : null,
        gap: index === 0 ? 0 : null,
    }));
}

export function useReplayCanvas({
    canvasRef,
    activeChunk,
    gridPositions,
    gridStatus,
    bounds,
    isBuffering,
    isPlaying,
    playbackSpeed,
    referenceChunk,
    replayTime,
    seek,
    selectedDriver,
    seekRevision,
    setIsPlaying,
    setReplayTime,
    timeRef,
    timing,
    timingStatus,
}) {
    const [standings, setStandings] = useState([]);
    const orderCacheRef = useRef({ revision: null, gridPositions: null, gridStatus: null, timing: null, timingStatus: null, order: [] });
    const trackLayer = useMemo(() => createTrackLayer(referenceChunk), [referenceChunk]);

    const updateStandings = useCallback((cars, time) => {
        const cache = orderCacheRef.current;
        if (cache.revision !== seekRevision || cache.gridPositions !== gridPositions || cache.gridStatus !== gridStatus
            || cache.timing !== timing || cache.timingStatus !== timingStatus) {
            cache.order = [];
            cache.revision = seekRevision;
            cache.gridPositions = gridPositions;
            cache.gridStatus = gridStatus;
            cache.timing = timing;
            cache.timingStatus = timingStatus;
        }
        if (!activeChunk) {
            setStandings([]);
            return;
        }
        if (timingStatus === 'ready') {
            setStandings(getTimingStandings(cars, timing, time));
            return;
        }
        const current = getEstimatedStandings(cars, cache.order);
        cache.order = current.map((entry) => entry.driver);
        setStandings(current);
    }, [activeChunk, gridPositions, gridStatus, seekRevision, timing, timingStatus]);

    const drawFrame = useCallback((time) => {
        const ctx = canvasRef.current?.getContext('2d');
        if (!ctx || !trackLayer) return [];
        ctx.drawImage(trackLayer.canvas, 0, 0);
        if (!activeChunk) return [];

        const cars = [];
        for (const [driver, samples] of Object.entries(activeChunk.byDriver)) {
            const sample = interpolateSample(samples, time);
            if (!sample || !Number.isFinite(sample.x) || !Number.isFinite(sample.y)) continue;
            const position = trackLayer.coordinates(sample.x, sample.y);
            const offset = gridStatus === 'ready' ? gridDistanceOffset(gridPositions[driver]) : 0;
            const distance = currentDistance(samples, time, sample);
            cars.push({
                driver, x: position.x, y: position.y,
                gridKnown: offset !== null,
                distance: gridStatus === 'ready' ? adjustedDistance(distance, gridPositions[driver]) : distance,
            });
        }

        for (const car of cars) {
            if (selectedDriver !== 'ALL' && selectedDriver !== car.driver) continue;
            const highlighted = selectedDriver === car.driver;
            ctx.beginPath();
            ctx.arc(car.x, car.y, highlighted ? 6 : 4, 0, Math.PI * 2);
            ctx.fillStyle = highlighted ? '#ef4444' : '#ffffff';
            ctx.fill();
            ctx.fillStyle = highlighted ? '#ef4444' : 'rgba(255,255,255,0.7)';
            ctx.font = highlighted ? 'bold 12px monospace' : '10px monospace';
            ctx.fillText(car.driver, car.x + 8, car.y + 4);
        }
        return cars;
    }, [activeChunk, canvasRef, gridPositions, gridStatus, selectedDriver, trackLayer]);

    useEffect(() => {
        if (!isPlaying || isBuffering || !activeChunk || !bounds) return;

        let requestId;
        let previousFrame = null;
        let lastUiUpdate = 0;
        let lastStandingsUpdate = 0;
        const animate = (now) => {
            if (previousFrame === null) previousFrame = now;
            const elapsed = Math.max(0, (now - previousFrame) / 1000) * playbackSpeed;
            previousFrame = now;
            const currentTime = Math.min(timeRef.current + elapsed, activeChunk.end, bounds.end_time);
            timeRef.current = currentTime;
            const cars = drawFrame(currentTime);

            if (now - lastUiUpdate >= UI_UPDATE_MS) {
                setReplayTime(currentTime);
                lastUiUpdate = now;
            }
            if (now - lastStandingsUpdate >= STANDINGS_UPDATE_MS) {
                updateStandings(cars, currentTime);
                lastStandingsUpdate = now;
            }

            if (currentTime >= bounds.end_time) {
                setReplayTime(bounds.end_time);
                setIsPlaying(false);
                return;
            }
            if (currentTime >= activeChunk.end) {
                void seek(currentTime);
                return;
            }
            requestId = requestAnimationFrame(animate);
        };
        requestId = requestAnimationFrame(animate);
        return () => cancelAnimationFrame(requestId);
    }, [activeChunk, bounds, drawFrame, isBuffering, isPlaying, playbackSpeed, seek, setIsPlaying, setReplayTime, timeRef, updateStandings]);

    useEffect(() => {
        if (isPlaying && !isBuffering && activeChunk) return;
        const requestId = requestAnimationFrame(() => {
            const cars = drawFrame(replayTime);
            updateStandings(cars, replayTime);
        });
        return () => cancelAnimationFrame(requestId);
    }, [activeChunk, drawFrame, isBuffering, isPlaying, replayTime, updateStandings]);

    return standings;
}
