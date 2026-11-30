import React, { useEffect, useMemo, useRef } from 'react';
import { findSampleIndex, getDrsState, interpolateSample } from '@/lib/replayTelemetry';

const CANVAS_WIDTH = 1200;
const CANVAS_HEIGHT = 140;
const PADDING = { top: 18, right: 16, bottom: 20, left: 44 };
const WINDOW_SIZE = 15;
const MAX_SAMPLE_GAP = 5;
const METRICS = [
    { key: 'speed', label: 'Velocidad', color: '#38bdf8', min: 0, max: 380, unit: ' km/h' },
    { key: 'rpm', label: 'RPM', color: '#a78bfa', min: 0, max: 15000, unit: '' },
    { key: 'throttle', label: 'Acelerador', color: '#22c55e', min: 0, max: 100, unit: '%' },
    { key: 'brake', label: 'Freno', color: '#ef4444', min: 0, max: 1, discrete: true },
    { key: 'n_gear', label: 'Marcha', color: '#f59e0b', min: 0, max: 8, discrete: true },
    { key: 'drs', label: 'DRS', color: '#2dd4bf', min: 0, max: 2, discrete: true },
];

function metricValue(point, metric) {
    if (!point) return null;
    if (metric.key === 'drs') {
        const state = getDrsState(point.drs);
        return state === 'Cerrado' ? 0 : state === 'Disponible' ? 1 : state === 'Abierto' ? 2 : null;
    }
    const value = point[metric.key];
    if (metric.key === 'brake' && typeof value === 'boolean') return Number(value);
    return Number.isFinite(value) ? value : null;
}

function currentLabel(point, metric) {
    const value = metricValue(point, metric);
    if (value === null) return '—';
    if (metric.key === 'drs') return getDrsState(point.drs);
    if (metric.key === 'brake') return value ? 'Activado' : 'Desactivado';
    return `${Math.round(value)}${metric.unit || ''}`;
}

function drawChart(canvas, points, current, metric, windowStart, windowEnd) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const { top, right, bottom, left } = PADDING;
    const chartWidth = CANVAS_WIDTH - left - right;
    const chartHeight = CANVAS_HEIGHT - top - bottom;
    const getX = (time) => left + ((time - windowStart) / WINDOW_SIZE) * chartWidth;
    const getY = (value) => top + chartHeight - ((value - metric.min) / (metric.max - metric.min)) * chartHeight;

    ctx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    ctx.fillStyle = '#09090b';
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.fillStyle = '#a1a1aa';
    ctx.font = '10px monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (let i = 0; i <= 4; i++) {
        const y = top + (chartHeight * i) / 4;
        ctx.beginPath();
        ctx.moveTo(left, y);
        ctx.lineTo(CANVAS_WIDTH - right, y);
        ctx.stroke();
        if (metric.key !== 'drs') {
            ctx.fillText(String(Math.round(metric.max - ((metric.max - metric.min) * i) / 4)), left - 8, y);
        }
    }
    ctx.textAlign = 'left';

    ctx.save();
    ctx.beginPath();
    ctx.rect(left, top, chartWidth, chartHeight);
    ctx.clip();
    ctx.beginPath();
    ctx.strokeStyle = metric.color;
    ctx.lineWidth = 2.5;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    let previous = null;
    for (const point of points) {
        const value = metricValue(point, metric);
        if (value === null) {
            previous = null;
            continue;
        }
        const x = getX(point.timestamp);
        const y = getY(value);
        if (!previous || point.timestamp - previous.timestamp > MAX_SAMPLE_GAP) {
            ctx.moveTo(x, y);
        } else {
            if (metric.discrete) ctx.lineTo(x, previous.y);
            ctx.lineTo(x, y);
        }
        previous = { timestamp: point.timestamp, y };
    }
    ctx.stroke();
    ctx.restore();

    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(getX(windowEnd), top);
    ctx.lineTo(getX(windowEnd), top + chartHeight);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 13px monospace';
    ctx.fillText(`${metric.label}: ${currentLabel(current, metric)}`, left + 8, top + 14);
}

function TelemetryChart({ points, current, metric, windowStart, windowEnd }) {
    const canvasRef = useRef(null);
    const label = `${metric.label}: ${currentLabel(current, metric)}`;

    useEffect(() => {
        if (canvasRef.current) drawChart(canvasRef.current, points, current, metric, windowStart, windowEnd);
    }, [points, current, metric, windowStart, windowEnd]);

    return (
        <div className="w-full rounded-lg overflow-hidden border border-zinc-800 bg-[#09090b] shadow-lg">
            <canvas
                ref={canvasRef}
                width={CANVAS_WIDTH}
                height={CANVAS_HEIGHT}
                role="img"
                aria-label={label}
                className="w-full h-auto object-contain"
            />
        </div>
    );
}

export const TelemetryCharts = ({ samples, driver, currentTime }) => {
    const window = useMemo(() => {
        const start = currentTime - WINDOW_SIZE;
        const firstIndex = Math.max(0, findSampleIndex(samples, start));
        const lastIndex = findSampleIndex(samples, currentTime);
        const points = lastIndex < 0 ? [] : samples.slice(firstIndex, lastIndex + 1);
        const current = interpolateSample(samples, currentTime);
        if (current && points[points.length - 1]?.timestamp !== current.timestamp) points.push(current);
        return { start, end: currentTime, points, current };
    }, [samples, currentTime]);

    return (
        <div className="w-full flex flex-col gap-4 mt-6">
            <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold text-zinc-400 uppercase tracking-widest">
                    Live Telemetry — {driver}
                </h3>
                <span className="text-[10px] text-zinc-500 font-mono uppercase tracking-widest">
                    T+ {window.start.toFixed(1)}s — {window.end.toFixed(1)}s
                </span>
            </div>
            <div className="grid grid-cols-1 gap-3">
                {METRICS.map((metric) => (
                    <TelemetryChart
                        key={metric.key}
                        points={window.points}
                        current={window.current}
                        metric={metric}
                        windowStart={window.start}
                        windowEnd={window.end}
                    />
                ))}
            </div>
        </div>
    );
};
