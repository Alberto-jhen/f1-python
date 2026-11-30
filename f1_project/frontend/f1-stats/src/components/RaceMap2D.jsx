import React, { useMemo, useRef, useState } from 'react';
import { useReplayBuffer } from '@/hooks/useReplayBuffer';
import { useReplayCanvas } from '@/hooks/useReplayCanvas';
import { findSampleIndex, includeAdjacentSamples } from '@/lib/replayTelemetry';
import { TelemetryCharts } from './TelemetryCharts';
import { ArrowRight, Clock3, Database, Gauge, Info, LoaderCircle, Pause, Play } from 'lucide-react';
import { GenericCombobox } from '@/components/GenericComobobox';

const PLAYBACK_SPEED_OPTIONS = [
    { label: '0.5× LENTA', value: '0.5' },
    { label: '1× NORMAL', value: '1' },
    { label: '2× RÁPIDA', value: '2' },
    { label: '5× MUY RÁPIDA', value: '5' },
];

function formatRaceClock(elapsedSeconds) {
    const centiseconds = Math.floor(Math.max(0, elapsedSeconds) * 100);
    const hours = Math.floor(centiseconds / 360000);
    const minutes = Math.floor((centiseconds % 360000) / 6000);
    const seconds = Math.floor((centiseconds % 6000) / 100);
    const hundredths = String(centiseconds % 100).padStart(2, '0');
    const formattedSeconds = `${String(seconds).padStart(2, '0')}.${hundredths}`;

    if (hours > 0) {
        return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${formattedSeconds}`;
    }

    return `${String(minutes).padStart(2, '0')}:${formattedSeconds}`;
}

export const RaceMap2D = ({ year, track }) => {
    const canvasRef = useRef(null);
    const [playbackSpeed, setPlaybackSpeed] = useState(1);
    const [selectedDriver, setSelectedDriver] = useState('ALL');
    const [draftSeek, setDraftSeek] = useState(null);
    const [seekRevision, setSeekRevision] = useState(0);
    const draggingRef = useRef(false);
    const resumeAfterSeekRef = useRef(false);
    const buffer = useReplayBuffer(year, track);
    const {
        activeChunk, activeIndex, bounds, chunks, drivers, error, gridPositions, gridStatus, isBuffering,
        isFetchingBackground, isLoading, isPlaying, isUsingCachedData,
        loadInitialData, referenceChunk, replayTime, seek, setIsPlaying,
        setReplayTime, timeRef, timing, timingStatus,
    } = buffer;
    const displayChunk = useMemo(() => includeAdjacentSamples(
        activeChunk, chunks.get(activeIndex - 1), chunks.get(activeIndex + 1),
    ), [activeChunk, activeIndex, chunks]);
    const liveStandings = useReplayCanvas({
        canvasRef, activeChunk: displayChunk, bounds, gridPositions, gridStatus,
        isBuffering, isPlaying, playbackSpeed, referenceChunk, replayTime, seek, seekRevision, selectedDriver, setIsPlaying,
        setReplayTime, timeRef, timing, timingStatus,
    });
    const displayedTime = draftSeek ?? replayTime;
    const displayedRaceTime = formatRaceClock(displayedTime - (bounds?.start_time ?? 0));
    const selectedSamples = useMemo(() => {
        if (!displayChunk || selectedDriver === 'ALL') return [];
        const current = displayChunk.byDriver[selectedDriver] || [];
        const previous = chunks.get(activeIndex - 1)?.byDriver[selectedDriver] || [];
        if (!previous.length) return current;
        const from = Math.max(0, findSampleIndex(previous, displayChunk.start - 15));
        const beforeCurrent = current.length ? current[0].timestamp : displayChunk.start;
        return previous.slice(from).filter((sample) => sample.timestamp < beforeCurrent).concat(current);
    }, [displayChunk, activeIndex, chunks, selectedDriver]);

    const seekManually = (time) => {
        setSeekRevision((revision) => revision + 1);
        void seek(time);
    };

    const startDragging = (event) => {
        event.currentTarget.setPointerCapture?.(event.pointerId);
        draggingRef.current = true;
        resumeAfterSeekRef.current = isPlaying;
        setIsPlaying(false);
    };

    const finishDragging = (event) => {
        if (!draggingRef.current) return;
        draggingRef.current = false;
        setDraftSeek(null);
        seekManually(Number(event.currentTarget.value));
        if (resumeAfterSeekRef.current) setIsPlaying(true);
    };

    const togglePlayback = () => {
        if (!isPlaying && bounds && timeRef.current >= bounds.end_time) {
            seekManually(bounds.start_time);
        }
        setIsPlaying(!isPlaying);
    };
    return (
        <div className="flex flex-col w-full gap-6 mt-8">
            <div className="flex flex-col gap-4 rounded-2xl border border-zinc-800/80 bg-gradient-to-br from-zinc-900/95 to-zinc-950 p-4 shadow-xl backdrop-blur-md lg:flex-row lg:items-center lg:justify-between lg:p-5">
                <div className="flex min-w-0 flex-wrap items-center gap-3">
                    <button
                        type="button"
                        onClick={loadInitialData}
                        disabled={isLoading}
                        className="inline-flex h-11 shrink-0 cursor-pointer items-center gap-2 rounded-xl border border-zinc-700 bg-zinc-800/80 px-4 text-xs font-bold tracking-wide text-zinc-100 transition-colors hover:border-zinc-600 hover:bg-zinc-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 disabled:cursor-wait disabled:opacity-60"
                    >
                        {isLoading ? (
                            <LoaderCircle className="size-4 animate-spin text-red-400" aria-hidden="true" />
                        ) : (
                            <Database className="size-4 text-zinc-400" aria-hidden="true" />
                        )}
                        {isLoading ? 'CARGANDO...' : 'CARGAR TELEMETRÍA'}
                    </button>

                    <button
                        type="button"
                        onClick={togglePlayback}
                        disabled={!bounds || isLoading || (!isPlaying && (isBuffering || !activeChunk))}
                        className="inline-flex h-11 w-36 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-xl border border-red-400/30 bg-gradient-to-r from-red-600 to-red-700 px-4 text-xs font-black tracking-wider text-white shadow-lg shadow-red-950/40 transition-all hover:from-red-500 hover:to-red-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                        {isPlaying ? (
                            <Pause className="size-4 text-white" fill="currentColor" strokeWidth={2.5} aria-hidden="true" />
                        ) : (
                            <Play className="size-4 text-white" fill="currentColor" strokeWidth={2.5} aria-hidden="true" />
                        )}
                        {isPlaying ? 'PAUSAR' : 'REPRODUCIR'}
                    </button>
                    <div className="flex basis-full items-center gap-2 text-[11px] text-zinc-500 sm:basis-auto">
                        <Info className="size-4 shrink-0 text-red-400" aria-hidden="true" />
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span><strong className="text-zinc-300">1.</strong> Carga telemetría</span>
                            <ArrowRight className="size-3.5 text-zinc-600" aria-hidden="true" />
                            <span><strong className="text-zinc-300">2.</strong> Pulsa Play</span>
                        </div>
                    </div>
                    
                    {(isFetchingBackground || isBuffering) && (
                        <span className="inline-flex items-center gap-2 rounded-full border border-amber-500/20 bg-amber-500/10 px-3 py-1 text-[10px] font-bold uppercase tracking-widest text-amber-400">
                            <span className="size-1.5 animate-pulse rounded-full bg-amber-400" />
                            Buffering...
                        </span>
                    )}
                </div>
                <div className="flex flex-wrap items-end gap-3 sm:gap-4">
                    <div className="w-full max-w-[12rem] sm:w-44">
                        <label className="mb-1.5 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-zinc-500">
                            <Gauge className="size-3.5 text-zinc-400" aria-hidden="true" />
                            Velocidad de replay
                        </label>
                        <GenericCombobox
                            options={PLAYBACK_SPEED_OPTIONS}
                            value={String(playbackSpeed)}
                            onChange={(value) => setPlaybackSpeed(Number(value))}
                            placeholder="Velocidad"
                            triggerBackgroundClassName="bg-zinc-950 hover:bg-zinc-900"
                            popoverBackgroundClassName="bg-zinc-900"
                        />
                    </div>

                    <div className="flex min-w-[10.5rem] flex-1 items-center gap-3 rounded-xl border border-red-500/20 bg-zinc-950/70 px-3 py-2 sm:flex-none">
                        <Clock3 className="size-5 shrink-0 text-red-400" aria-hidden="true" />
                        <div className="min-w-0">
                            <p className="text-[9px] font-bold uppercase tracking-widest text-zinc-500">Tiempo de carrera</p>
                            <p className="font-mono text-lg font-bold tabular-nums tracking-wide text-white">{displayedRaceTime}</p>
                            <p className="text-[9px] text-zinc-600">Desde el inicio de la replay</p>
                        </div>
                    </div>
                </div>
            </div>

            {bounds && (
                <div className="flex flex-wrap items-center gap-3 rounded-xl border border-zinc-800 bg-zinc-950/70 px-4 py-2">
                    <label htmlFor="replay-seek" className="text-xs font-bold uppercase tracking-wide text-zinc-400">
                        Posición de la replay
                    </label>
                    <input
                        id="replay-seek"
                        type="range"
                        min={bounds.start_time}
                        max={bounds.end_time}
                        step="0.1"
                        value={displayedTime}
                        onPointerDown={startDragging}
                        onPointerUp={finishDragging}
                        onPointerCancel={finishDragging}
                        onChange={(event) => {
                            const value = Number(event.currentTarget.value);
                            if (draggingRef.current) setDraftSeek(value);
                            else seekManually(value);
                        }}
                        aria-valuetext={`${formatRaceClock(displayedTime - bounds.start_time)} de ${formatRaceClock(bounds.end_time - bounds.start_time)}`}
                        className="min-h-11 min-w-32 flex-1 cursor-pointer accent-red-500"
                    />
                    <span className="font-mono text-xs tabular-nums text-zinc-400">
                        {displayedRaceTime} / {formatRaceClock(bounds.end_time - bounds.start_time)}
                    </span>
                </div>
            )}
            {error && (
                <p role="alert" className="text-sm text-red-400">
                    {error}
                    {bounds && (
                        <button type="button" onClick={() => seekManually(replayTime)} className="ml-2 underline">
                            Reintentar
                        </button>
                    )}
                </p>
            )}

            <div className="flex flex-col lg:flex-row gap-6 h-[600px]">
                <div className="flex-grow relative rounded-xl overflow-hidden bg-[#09090b] border border-zinc-800 shadow-2xl ring-1 ring-white/5">
                    <div className="absolute inset-0 pointer-events-none bg-[radial-gradient(ellipse_at_center,_var(--tw-gradient-stops))] from-zinc-800/20 via-transparent to-transparent opacity-50"></div>
                    <div className="pointer-events-none absolute left-4 top-4 flex items-center gap-2 rounded-full border border-zinc-700/70 bg-zinc-950/85 px-3 py-1.5 backdrop-blur">
                        <span
                            className={`size-2 rounded-full ${
                                isLoading
                                    ? 'animate-pulse bg-amber-400'
                                    : bounds
                                        ? isPlaying
                                            ? 'animate-pulse bg-red-400'
                                            : 'bg-emerald-400'
                                        : 'bg-zinc-600'
                            }`}
                        />
                        <span className="font-mono text-[10px] font-bold tracking-widest text-zinc-300">
                            {isLoading
                                ? 'CARGANDO TELEMETRÍA'
                                : bounds
                                    ? isPlaying
                                        ? 'REPLAY EN CURSO'
                                        : 'REPLAY LISTA'
                                    : 'ESPERANDO TELEMETRÍA'}
                        </span>
                        {isUsingCachedData && bounds && (
                            <span className="border-l border-zinc-700 pl-2 text-[9px] font-bold uppercase tracking-wider text-amber-400">
                                Caché
                            </span>
                        )}
                    </div>
                    
                    <canvas 
                        ref={canvasRef} 
                        width={1200} 
                        height={800} 
                        className="w-full h-full object-contain"
                    />
                </div>

                {/* --- DYNAMIC LEADERBOARD --- */}
                <div className="w-full lg:w-72 flex flex-col bg-zinc-900/80 rounded-xl border border-zinc-800 overflow-hidden shadow-xl backdrop-blur-sm">
                    <div className="p-4 border-b border-zinc-800 bg-zinc-950/50 flex justify-between items-end">
                        <div>
                            <h3 className="text-xs font-bold text-zinc-400 uppercase tracking-widest">Live Standings</h3>
                            <p className="text-[10px] text-zinc-400 mt-1">
                                {timingStatus === 'ready' ? 'Δ al líder · cronometraje' : 'Δ al líder no disponible'}
                            </p>
                            {bounds && timingStatus === 'loading' && (
                                <p className="text-[10px] text-zinc-400 mt-1">Cargando cronometraje…</p>
                            )}
                            {bounds && timingStatus === 'unavailable' && (
                                <p className="text-[10px] text-amber-400 mt-1">Cronometraje no disponible: posiciones estimadas</p>
                            )}
                            {timingStatus === 'ready' && liveStandings.some((entry) => entry.position === null) && (
                                <p className="text-[10px] text-amber-400 mt-1">Cronometraje incompleto para algunos pilotos</p>
                            )}
                            {bounds && timingStatus !== 'ready' && gridStatus === 'loading' && (
                                <p className="text-[10px] text-zinc-400 mt-1">Cargando parrilla de salida…</p>
                            )}
                            {bounds && timingStatus !== 'ready' && gridStatus === 'unavailable' && (
                                <p className="text-[10px] text-amber-400 mt-1">Parrilla no disponible: posiciones sin ajuste</p>
                            )}
                            {timingStatus !== 'ready' && gridStatus === 'ready' && drivers.some((driver) => !gridPositions[driver]) && (
                                <p className="text-[10px] text-amber-400 mt-1">Algunos pilotos no tienen posición de salida disponible</p>
                            )}
                        </div>
                    </div>
                    
                    <div className="flex-grow overflow-y-auto p-2 scrollbar-thin scrollbar-thumb-zinc-700 scrollbar-track-transparent">
                        <button
                            onClick={() => setSelectedDriver('ALL')}
                            className={`w-full text-left px-4 py-2 rounded-lg text-sm font-bold font-mono transition-all mb-2 ${
                                selectedDriver === 'ALL' 
                                ? 'bg-red-600/20 text-red-500 border border-red-500/30' 
                                : 'text-zinc-400 hover:bg-zinc-800 hover:text-white border border-transparent'
                            }`}
                        >
                            VER TODOS
                        </button>
                        
                        {/* Map through liveStandings to reflect real-time order */}
                        {liveStandings.map(({ driver, position, gap, gapStale }, index) => (
                            <button
                                key={driver}
                                onClick={() => setSelectedDriver(driver)}
                                className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm font-mono transition-all mb-1 ${
                                    selectedDriver === driver 
                                    ? 'bg-zinc-800 text-white border border-zinc-600 shadow-inner' 
                                    : 'text-zinc-500 hover:bg-zinc-800/50 hover:text-zinc-300 border border-transparent'
                                }`}
                            >
                                <div className="flex items-center gap-3">
                                    {/* Display the explicit position with conditional styling */}
                                    <span className={`font-black text-xs w-4 text-center ${index === 0 ? 'text-amber-400' : index === 1 ? 'text-zinc-300' : index === 2 ? 'text-amber-700' : 'text-zinc-600'}`}>
                                        {position ?? '—'}
                                    </span>
                                    <span className="font-bold">{driver}</span>
                                </div>
                                <span className="text-xs tabular-nums text-zinc-400" title={gapStale
                                    ? 'Última diferencia publicada'
                                    : gap === null && timingStatus === 'ready' ? 'Diferencia no actualizada para el líder actual' : undefined}>
                                    {gap === null ? '—' : position === 1 ? 'LÍDER'
                                        : typeof gap === 'string' ? gap : `${gapStale ? '≈' : ''}+${gap.toFixed(1)} s`}
                                </span>
                            </button>
                        ))}
                    </div>
                </div>
            </div>

            {/* Live telemetry charts for the selected driver. */}
            {selectedDriver !== 'ALL' && (
                <TelemetryCharts
                    samples={selectedSamples}
                    driver={selectedDriver}
                    currentTime={replayTime}
                />
            )}
        </div>
    );
};
