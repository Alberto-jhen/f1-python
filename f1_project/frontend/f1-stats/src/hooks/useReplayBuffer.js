import { useCallback, useEffect, useRef, useState } from 'react';
import { deployReplayService, getReplayBounds, getReplayGrid, getReplayTiming, triggerDataIngestion } from '@/service/apiService.ts';
import { getChunkIndex, indexTelemetry, indexTiming } from '@/lib/replayTelemetry';

export const CHUNK_SIZE = 300;
const MAX_CACHED_CHUNKS = 4;
const BUFFER_THRESHOLD = 70;
const RESPONSE_LIMIT = 20000;

function createTrackReference(chunk) {
    const drivers = Object.values(chunk.byDriver);
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const samples of drivers) {
        for (const point of samples) {
            if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
            minX = Math.min(minX, point.x);
            maxX = Math.max(maxX, point.x);
            minY = Math.min(minY, point.y);
            maxY = Math.max(maxY, point.y);
        }
    }
    return {
        bounds: { minX, maxX, minY, maxY },
        samples: (drivers[0] || []).map(({ timestamp, x, y }) => ({ timestamp, x, y })),
    };
}

export function useReplayBuffer(year, track) {
    const cacheRef = useRef(new Map());
    const pendingRef = useRef(new Map());
    const failedPrefetchRef = useRef(new Set());
    const generationRef = useRef(0);
    const seekVersionRef = useRef(0);
    const activeIndexRef = useRef(0);
    const timeRef = useRef(0);
    const gridAbortRef = useRef(null);
    const timingAbortRef = useRef(null);

    const [bounds, setBounds] = useState(null);
    const [chunks, setChunks] = useState(new Map());
    const [activeIndex, setActiveIndex] = useState(0);
    const [referenceChunk, setReferenceChunk] = useState(null);
    const [drivers, setDrivers] = useState([]);
    const [replayTime, setReplayTime] = useState(0);
    const [isLoading, setIsLoading] = useState(false);
    const [isBuffering, setIsBuffering] = useState(false);
    const [isFetchingBackground, setIsFetchingBackground] = useState(false);
    const [isUsingCachedData, setIsUsingCachedData] = useState(false);
    const [isPlaying, setIsPlaying] = useState(false);
    const [error, setError] = useState('');
    const [gridPositions, setGridPositions] = useState({});
    const [gridStatus, setGridStatus] = useState('idle');
    const [timing, setTiming] = useState({});
    const [timingStatus, setTimingStatus] = useState('idle');

    useEffect(() => () => {
        generationRef.current += 1;
        seekVersionRef.current += 1;
        gridAbortRef.current?.abort();
        timingAbortRef.current?.abort();
    }, []);

    const fetchChunk = useCallback(async (index, sessionBounds) => {
        const cached = cacheRef.current.get(index);
        if (cached) {
            cacheRef.current.delete(index);
            cacheRef.current.set(index, cached);
            return cached;
        }
        if (pendingRef.current.has(index)) return pendingRef.current.get(index);

        const generation = generationRef.current;
        const start = sessionBounds.start_time + index * CHUNK_SIZE;
        const end = Math.min(start + CHUNK_SIZE, sessionBounds.end_time);
        const request = (async () => {
            try {
                const fetchInterval = async (from, to, split = false) => {
                    let response;
                    try {
                        response = await deployReplayService(year, track, from, to);
                    } catch (requestError) {
                        if (split && requestError?.message === 'No telemetry data found for this time chunk in this race') return [];
                        throw requestError;
                    }
                    if (generation !== generationRef.current) return [];
                    const rows = response.data || [];
                    if (rows.length < RESPONSE_LIMIT) return rows;
                    if (to - from < 0.01) throw new Error('El intervalo contiene demasiadas muestras.');
                    const middle = (from + to) / 2;
                    const [left, right] = await Promise.all([
                        fetchInterval(from, middle, true),
                        fetchInterval(middle, to, true),
                    ]);
                    const boundary = new Set(left.filter((row) => row.timestamp === middle).map((row) => row.driver));
                    return left.concat(right.filter((row) => row.timestamp !== middle || !boundary.has(row.driver)));
                };
                const rows = await fetchInterval(start, end);
                if (generation !== generationRef.current) return null;
                if (!rows.length) throw new Error('No hay telemetría en este intervalo.');

                const byDriver = indexTelemetry(rows);
                const chunk = { index, start, end, byDriver };

                cacheRef.current.set(index, chunk);
                while (cacheRef.current.size > MAX_CACHED_CHUNKS) {
                    const oldest = [...cacheRef.current.keys()].find((key) => key !== activeIndexRef.current && key !== index);
                    if (oldest === undefined) break;
                    cacheRef.current.delete(oldest);
                }
                setChunks(new Map(cacheRef.current));
                setDrivers((previous) => [...new Set([...previous, ...Object.keys(byDriver)])]);
                failedPrefetchRef.current.delete(index);
                return chunk;
            } finally {
                if (generation === generationRef.current) pendingRef.current.delete(index);
            }
        })();
        pendingRef.current.set(index, request);
        return request;
    }, [year, track]);

    const loadInitialData = useCallback(async () => {
        const generation = ++generationRef.current;
        seekVersionRef.current += 1;
        gridAbortRef.current?.abort();
        timingAbortRef.current?.abort();
        cacheRef.current = new Map();
        pendingRef.current = new Map();
        failedPrefetchRef.current = new Set();
        activeIndexRef.current = 0;
        setChunks(new Map());
        setBounds(null);
        setReferenceChunk(null);
        setDrivers([]);
        setActiveIndex(0);
        setIsPlaying(false);
        setIsBuffering(false);
        setIsFetchingBackground(false);
        setIsUsingCachedData(false);
        setGridPositions({});
        setGridStatus('idle');
        setTiming({});
        setTimingStatus('idle');
        setError('');
        setIsLoading(true);

        try {
            let sessionBounds = await getReplayBounds(year, track);
            if (generation !== generationRef.current) return;
            const cached = sessionBounds.end_time > sessionBounds.start_time;
            if (!cached) {
                await triggerDataIngestion(year, track);
                if (generation !== generationRef.current) return;
                sessionBounds = await getReplayBounds(year, track);
                if (generation !== generationRef.current) return;
            }

            if (!Number.isFinite(sessionBounds.start_time) || !Number.isFinite(sessionBounds.end_time)
                || sessionBounds.start_time < 0 || sessionBounds.end_time <= sessionBounds.start_time) {
                throw new Error('No hay datos de telemetría para esta carrera.');
            }

            const controller = new AbortController();
            gridAbortRef.current = controller;
            const timeoutId = setTimeout(() => {
                controller.abort();
                if (generation === generationRef.current) setGridStatus('unavailable');
            }, 30000);
            setGridStatus('loading');
            void getReplayGrid(year, track, controller.signal)
                .then((response) => {
                    if (generation !== generationRef.current || controller.signal.aborted) return;
                    const raw = response?.grid_positions;
                    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Parrilla no válida');
                    const entries = Object.entries(raw).filter(([driver, position]) =>
                        driver && Number.isInteger(position) && position > 0
                    );
                    if (!entries.length) throw new Error('Parrilla no disponible');
                    setGridPositions(Object.fromEntries(entries));
                    setGridStatus('ready');
                })
                .catch(() => {
                    if (generation === generationRef.current) setGridStatus('unavailable');
                })
                .finally(() => clearTimeout(timeoutId));

            const timingController = new AbortController();
            timingAbortRef.current = timingController;
            const timingTimeoutId = setTimeout(() => {
                timingController.abort();
                if (generation === generationRef.current) setTimingStatus('unavailable');
            }, 30000);
            setTimingStatus('loading');
            void getReplayTiming(year, track, timingController.signal)
                .then((response) => {
                    if (generation !== generationRef.current || timingController.signal.aborted) return;
                    const indexed = indexTiming(response?.timing);
                    if (!Object.keys(indexed).length) throw new Error('Cronometraje no disponible');
                    setTiming(indexed);
                    setTimingStatus('ready');
                })
                .catch(() => {
                    if (generation === generationRef.current) setTimingStatus('unavailable');
                })
                .finally(() => clearTimeout(timingTimeoutId));

            const firstChunk = await fetchChunk(0, sessionBounds);
            if (generation !== generationRef.current || !firstChunk) return;
            timeRef.current = sessionBounds.start_time;
            setReplayTime(sessionBounds.start_time);
            setReferenceChunk(createTrackReference(firstChunk));
            setBounds(sessionBounds);
            setIsUsingCachedData(cached);
        } catch (loadError) {
            if (generation === generationRef.current) {
                console.error('Error al cargar la telemetría:', loadError);
                setError(loadError.message || 'No se pudo cargar la telemetría.');
            }
        } finally {
            if (generation === generationRef.current) setIsLoading(false);
        }
    }, [fetchChunk, track, year]);

    const seek = useCallback(async (requestedTime) => {
        if (!bounds) return;
        const time = Math.max(bounds.start_time, Math.min(bounds.end_time, requestedTime));
        const index = getChunkIndex(time, bounds.start_time, bounds.end_time, CHUNK_SIZE);
        const version = ++seekVersionRef.current;
        const generation = generationRef.current;
        activeIndexRef.current = index;
        timeRef.current = time;
        setReplayTime(time);
        setActiveIndex(index);
        setError('');

        const prefetchHistory = () => {
            if (index <= 0 || version !== seekVersionRef.current || generation !== generationRef.current
                || cacheRef.current.has(index - 1) || pendingRef.current.has(index - 1)) return;
            void fetchChunk(index - 1, bounds).catch(() => {});
        };

        if (cacheRef.current.has(index)) {
            setIsBuffering(false);
            await fetchChunk(index, bounds);
            prefetchHistory();
            return;
        }

        setIsBuffering(true);
        try {
            await fetchChunk(index, bounds);
            prefetchHistory();
        } catch (seekError) {
            if (version === seekVersionRef.current && generation === generationRef.current) {
                console.error('Error al cargar el intervalo:', seekError);
                setError('No se pudo cargar este intervalo. Prueba a seleccionarlo de nuevo.');
                setIsPlaying(false);
            }
        } finally {
            if (version === seekVersionRef.current && generation === generationRef.current) {
                setIsBuffering(false);
            }
        }
    }, [bounds, fetchChunk]);

    const activeChunk = chunks.get(activeIndex) || null;

    useEffect(() => {
        if (!isPlaying || !bounds || !activeChunk || isBuffering) return;
        const nextIndex = activeIndex + 1;
        if (activeChunk.end >= bounds.end_time || replayTime < activeChunk.end - BUFFER_THRESHOLD
            || chunks.has(nextIndex) || pendingRef.current.has(nextIndex)
            || failedPrefetchRef.current.has(nextIndex)) return;

        const generation = generationRef.current;
        setIsFetchingBackground(true);
        fetchChunk(nextIndex, bounds)
            .catch(() => {
                if (generation === generationRef.current) failedPrefetchRef.current.add(nextIndex);
            })
            .finally(() => {
                if (generation === generationRef.current) setIsFetchingBackground(false);
            });
    }, [activeChunk, activeIndex, bounds, chunks, fetchChunk, isBuffering, isPlaying, replayTime]);

    return {
        activeChunk,
        activeIndex,
        bounds,
        chunks,
        drivers,
        error,
        gridPositions,
        gridStatus,
        isBuffering,
        isFetchingBackground,
        isLoading,
        isPlaying,
        isUsingCachedData,
        loadInitialData,
        referenceChunk,
        replayTime,
        seek,
        setIsPlaying,
        setReplayTime,
        timeRef,
        timing,
        timingStatus,
    };
}
