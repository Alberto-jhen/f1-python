import React from 'react';
import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TelemetryCharts } from './TelemetryCharts';

const context = () => ({
    clearRect: vi.fn(), fillRect: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(),
    lineTo: vi.fn(), stroke: vi.fn(), fillText: vi.fn(), save: vi.fn(), rect: vi.fn(),
    clip: vi.fn(), restore: vi.fn(), setLineDash: vi.fn(),
});

describe('TelemetryCharts', () => {
    beforeEach(() => {
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => context());
    });
    afterEach(() => vi.restoreAllMocks());

    it('plots interpolated continuous values and holds the last discrete values', () => {
        const samples = [
            { timestamp: 0, speed: 200, rpm: 10000, throttle: 20, brake: 0, n_gear: 3, drs: 8 },
            { timestamp: 2, speed: 240, rpm: 12000, throttle: 80, brake: 1, n_gear: 4, drs: 12 },
        ];
        const { rerender } = render(<TelemetryCharts samples={samples} driver="AAA" currentTime={1} />);
        expect(screen.getByRole('img', { name: 'Velocidad: 220 km/h' })).toBeInTheDocument();
        expect(screen.getByRole('img', { name: 'RPM: 11000' })).toBeInTheDocument();
        expect(screen.getByRole('img', { name: 'Acelerador: 50%' })).toBeInTheDocument();
        expect(screen.getByRole('img', { name: 'Freno: Desactivado' })).toBeInTheDocument();
        expect(screen.getByRole('img', { name: 'Marcha: 3' })).toBeInTheDocument();
        expect(screen.getByRole('img', { name: 'DRS: Disponible' })).toBeInTheDocument();
        rerender(<TelemetryCharts samples={samples} driver="AAA" currentTime={2} />);
        expect(screen.getByRole('img', { name: 'DRS: Abierto' })).toBeInTheDocument();
        expect(screen.getByRole('img', { name: 'Freno: Activado' })).toBeInTheDocument();
    });

    it('does not invent values before, after, or across gaps in the data', () => {
        const samples = [
            { timestamp: 10, speed: 200, drs: 9 },
            { timestamp: 20, speed: 250, drs: 14 },
        ];
        const { rerender } = render(<TelemetryCharts samples={samples} driver="AAA" currentTime={10} />);
        expect(screen.getByRole('img', { name: 'DRS: —' })).toBeInTheDocument();
        expect(screen.getByRole('img', { name: 'RPM: —' })).toBeInTheDocument();
        rerender(<TelemetryCharts samples={samples} driver="AAA" currentTime={15} />);
        expect(screen.getByRole('img', { name: 'Velocidad: —' })).toBeInTheDocument();
        rerender(<TelemetryCharts samples={samples} driver="AAA" currentTime={9} />);
        expect(screen.getByRole('img', { name: 'Velocidad: —' })).toBeInTheDocument();
        rerender(<TelemetryCharts samples={samples} driver="AAA" currentTime={21} />);
        expect(screen.getByRole('img', { name: 'Velocidad: —' })).toBeInTheDocument();
    });
});
