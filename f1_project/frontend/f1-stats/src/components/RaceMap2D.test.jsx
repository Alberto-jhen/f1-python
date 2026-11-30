import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deployReplayService, getReplayBounds, getReplayGrid, getReplayTiming } from '@/service/apiService.ts';
import { RaceMap2D } from './RaceMap2D';

vi.mock('@/service/apiService.ts', () => ({
    deployReplayService: vi.fn(),
    getReplayBounds: vi.fn(),
    getReplayGrid: vi.fn(),
    getReplayTiming: vi.fn(),
    triggerDataIngestion: vi.fn(),
}));
vi.mock('@/components/GenericComobobox', () => ({ GenericCombobox: () => null }));

function createContext() {
    return {
        fillRect: vi.fn(), clearRect: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(),
        stroke: vi.fn(), drawImage: vi.fn(), arc: vi.fn(), fill: vi.fn(), fillText: vi.fn(),
        save: vi.fn(), restore: vi.fn(), rect: vi.fn(), clip: vi.fn(), setLineDash: vi.fn(),
    };
}

function rows(start, end) {
    const times = [...new Set([start, start + 1, start + 2, start + 50, start + 51, end - 0.1, end])]
        .filter((time) => time <= end);
    return times.flatMap((timestamp) => ['AAA', 'BBB'].map((driver) => ({
        driver, timestamp, x: timestamp, y: timestamp / 2,
        distance: timestamp * 100 - (driver === 'BBB' ? 50 : 0),
        speed: 200, rpm: 10000, throttle: 50, brake: 0, n_gear: 4, drs: 8,
    })));
}

describe('RaceMap2D', () => {
    let frames;
    let nextFrame;
    const advanceFrame = (time) => {
        const callbacks = [...frames.values()];
        frames.clear();
        act(() => callbacks.forEach((callback) => callback(time)));
    };

    beforeEach(() => {
        frames = new Map();
        nextFrame = 0;
        vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
            frames.set(++nextFrame, callback);
            return nextFrame;
        });
        vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => frames.delete(id));
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(createContext);
        getReplayBounds.mockResolvedValue({ start_time: 0, end_time: 900 });
        getReplayGrid.mockResolvedValue({ grid_positions: { AAA: 1, BBB: 2 } });
        getReplayTiming.mockRejectedValue(new Error('unavailable'));
        deployReplayService.mockImplementation(async (_year, _track, start, end) => ({ data: rows(start, end) }));
    });
    afterEach(() => {
        cleanup();
        vi.restoreAllMocks();
        vi.clearAllMocks();
    });

    async function load() {
        render(<RaceMap2D year={2024} track="Test" />);
        fireEvent.click(screen.getByRole('button', { name: 'CARGAR TELEMETRÍA' }));
        return screen.findByRole('slider', { name: 'Posición de la replay' });
    }

    it('commits dragging once, supports keyboard-style changes and shows charts without inventing gaps', async () => {
        const slider = await load();
        fireEvent.change(slider, { target: { value: '1' } });
        advanceFrame(100);
        expect(screen.getByText('Δ al líder no disponible')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /AAA.*LÍDER/ })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /2BBB.*—/ })).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: /AAA.*LÍDER/ }));
        expect(screen.getByRole('img', { name: 'Velocidad: 200 km/h' })).toBeInTheDocument();
        expect(screen.getByRole('img', { name: 'DRS: Disponible' })).toBeInTheDocument();

        fireEvent.pointerDown(slider, { pointerId: 1 });
        fireEvent.change(slider, { target: { value: '350' } });
        fireEvent.change(slider, { target: { value: '650' } });
        expect(deployReplayService).toHaveBeenCalledTimes(1);
        fireEvent.pointerUp(slider, { pointerId: 1 });
        await waitFor(() => expect(deployReplayService).toHaveBeenCalledWith(2024, 'Test', 600, 900));
        await waitFor(() => expect(deployReplayService).toHaveBeenCalledWith(2024, 'Test', 300, 600));
        expect(deployReplayService).toHaveBeenCalledTimes(3);
        await waitFor(() => expect(screen.getByRole('button', { name: 'REPRODUCIR' })).toBeEnabled());
    });

    it('stops at the end of the race and can restart from the beginning', async () => {
        const slider = await load();
        fireEvent.change(slider, { target: { value: '899.9' } });
        await waitFor(() => expect(screen.getByRole('button', { name: 'REPRODUCIR' })).toBeEnabled());
        fireEvent.click(screen.getByRole('button', { name: 'REPRODUCIR' }));
        advanceFrame(1000);
        advanceFrame(1100);
        expect(screen.getByRole('button', { name: 'REPRODUCIR' })).toBeInTheDocument();
        expect(slider).toHaveValue('900');
        fireEvent.click(screen.getByRole('button', { name: 'REPRODUCIR' }));
        expect(slider).toHaveValue('0');
        expect(screen.getByRole('button', { name: 'PAUSAR' })).toBeInTheDocument();
    });

    it('uses valid samples before a distance anomaly without estimating at the anomaly', async () => {
        deployReplayService.mockImplementation(async (_year, _track, start, end) => ({
            data: rows(start, end).map((point) => point.driver === 'BBB' && point.timestamp === 2
                ? { ...point, distance: 1 }
                : point),
        }));
        const slider = await load();
        fireEvent.change(slider, { target: { value: '1' } });
        advanceFrame(100);
        expect(screen.getByRole('button', { name: /2BBB.*—/ })).toBeInTheDocument();
        fireEvent.change(slider, { target: { value: '2' } });
        advanceFrame(200);
        expect(screen.getByRole('button', { name: /—BBB.*—/ })).toBeInTheDocument();
    });

    it('does not show distance-derived gaps when the estimated leader changes', async () => {
        const distances = { AAA: [0, 100, 150, 300], BBB: [-50, 50, 190, null] };
        deployReplayService.mockImplementation(async () => ({
            data: [0, 1, 2, 3].flatMap((timestamp) => ['AAA', 'BBB'].map((driver) => ({
                driver, timestamp, x: timestamp, y: timestamp / 2, distance: distances[driver][timestamp],
            }))),
        }));
        const slider = await load();
        fireEvent.change(slider, { target: { value: '1' } });
        advanceFrame(100);
        expect(screen.getByRole('button', { name: /BBB.*—/ })).toBeInTheDocument();
        fireEvent.change(slider, { target: { value: '2' } });
        advanceFrame(2000);
        expect(screen.getByRole('button', { name: /BBB.*LÍDER/ })).toBeInTheDocument();
        fireEvent.change(slider, { target: { value: '3' } });
        advanceFrame(3000);
        expect(screen.getByRole('button', { name: /AAA.*LÍDER/ })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /BBB.*—/ })).toBeInTheDocument();
    });

    it('orders equal travelled distances by the grid but still allows overtaking', async () => {
        deployReplayService.mockImplementation(async () => ({
            data: [0, 1, 2].flatMap((timestamp) => ['BBB', 'AAA'].map((driver) => ({
                driver, timestamp, x: timestamp, y: timestamp,
                distance: timestamp * 100 + (driver === 'BBB' && timestamp === 2 ? 20 : 0),
            }))),
        }));
        const slider = await load();
        fireEvent.change(slider, { target: { value: '1' } });
        advanceFrame(100);
        expect(screen.getByRole('button', { name: /1AAA.*LÍDER/ })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /2BBB.*—/ })).toBeInTheDocument();
        fireEvent.change(slider, { target: { value: '2' } });
        advanceFrame(200);
        expect(screen.getByRole('button', { name: /1BBB.*LÍDER/ })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /2AAA.*—/ })).toBeInTheDocument();
    });

    it('uses timing instead of accumulated distance after a stop and when seeking', async () => {
        getReplayTiming.mockResolvedValueOnce({ timing: {
            AAA: [[0, 1, null], [50, 2, 4.6], [51, 2, '1 vuelta']],
            BBB: [[0, 2, 2.2], [50, 1, null]],
        } });
        const slider = await load();
        await screen.findByText('Δ al líder · cronometraje');
        fireEvent.change(slider, { target: { value: '1' } });
        advanceFrame(100);
        expect(screen.getByRole('button', { name: /1AAA.*LÍDER/ })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /2BBB.*\+2\.2 s/ })).toBeInTheDocument();
        fireEvent.change(slider, { target: { value: '50' } });
        advanceFrame(200);
        expect(screen.getByRole('button', { name: /1BBB.*LÍDER/ })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /2AAA.*\+4\.6 s/ })).toBeInTheDocument();
        fireEvent.change(slider, { target: { value: '51' } });
        advanceFrame(300);
        expect(screen.getByRole('button', { name: /2AAA.*1 vuelta/ })).toBeInTheDocument();
        fireEvent.change(slider, { target: { value: '1' } });
        advanceFrame(400);
        expect(screen.getByRole('button', { name: /1AAA.*LÍDER/ })).toBeInTheDocument();
    });

    it('does not invent positions when timing is missing', async () => {
        getReplayTiming.mockResolvedValueOnce({ timing: { AAA: [[0, 1, null]] } });
        const slider = await load();
        await screen.findByText('Δ al líder · cronometraje');
        fireEvent.change(slider, { target: { value: '1' } });
        advanceFrame(100);
        expect(screen.getByRole('button', { name: /1AAA.*LÍDER/ })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /—BBB.*—/ })).toBeInTheDocument();
        expect(screen.getByText('Cronometraje incompleto para algunos pilotos')).toBeInTheDocument();
    });

    it('marks conflicting positions as unknown until timing updates arrive', async () => {
        getReplayTiming.mockResolvedValueOnce({ timing: {
            AAA: [[0, 1, null], [1, 2, 0.3]],
            BBB: [[0, 2, 0.3], [2, 1, null]],
        } });
        const slider = await load();
        await screen.findByText('Δ al líder · cronometraje');
        fireEvent.change(slider, { target: { value: '1' } });
        advanceFrame(100);
        expect(screen.getByRole('button', { name: /—AAA.*—/ })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /—BBB.*—/ })).toBeInTheDocument();
        fireEvent.change(slider, { target: { value: '2' } });
        advanceFrame(200);
        expect(screen.getByRole('button', { name: /1BBB.*LÍDER/ })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /2AAA.*—/ })).toBeInTheDocument();
    });

    it('marks an old timing gap as the last published value', async () => {
        getReplayTiming.mockResolvedValueOnce({ timing: {
            AAA: [[0, 1, null]],
            BBB: [[44, 2, 2.2], [50, 3, 2.2], [51, 2, 3.1]],
        } });
        const slider = await load();
        await screen.findByText('Δ al líder · cronometraje');
        fireEvent.change(slider, { target: { value: '50' } });
        advanceFrame(100);
        expect(screen.getByRole('button', { name: /3BBB.*≈\+2\.2 s/ })).toBeInTheDocument();
        fireEvent.change(slider, { target: { value: '51' } });
        advanceFrame(200);
        expect(screen.getByRole('button', { name: /2BBB.*\+3\.1 s/ })).toBeInTheDocument();
    });

    it('keeps a 15 metre margin only for estimated positions and resets it on seek', async () => {
        const distances = { AAA: [100, 200, 300, 400], BBB: [100, 215, 325, 430] };
        deployReplayService.mockImplementation(async () => ({
            data: [0, 1, 2, 3].flatMap((timestamp) => ['AAA', 'BBB'].map((driver) => ({
                driver, timestamp, x: timestamp, y: timestamp, distance: distances[driver][timestamp],
            }))),
        }));
        const slider = await load();
        advanceFrame(100);
        expect(screen.getByRole('button', { name: /1AAA.*LÍDER/ })).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'REPRODUCIR' }));
        advanceFrame(1000);
        advanceFrame(2000);
        expect(screen.getByRole('button', { name: /1AAA.*LÍDER/ })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /2BBB.*—/ })).toBeInTheDocument();
        advanceFrame(3000);
        expect(screen.getByRole('button', { name: /1AAA.*LÍDER/ })).toBeInTheDocument();
        advanceFrame(4000);
        expect(screen.getByRole('button', { name: /1BBB.*LÍDER/ })).toBeInTheDocument();
        fireEvent.change(slider, { target: { value: '1' } });
        advanceFrame(4000);
        expect(screen.getByRole('button', { name: /1BBB.*LÍDER/ })).toBeInTheDocument();
    });

    it('uses grid offsets consistently when the leader did not start on pole', async () => {
        getReplayGrid.mockResolvedValueOnce({ grid_positions: { AAA: 4, BBB: 2 } });
        deployReplayService.mockImplementation(async (_year, _track, start, end) => ({
            data: rows(start, end).map((point) => ({
                ...point,
                distance: point.timestamp * 100 + (point.driver === 'AAA' ? 40 : 0),
            })),
        }));
        const slider = await load();
        fireEvent.change(slider, { target: { value: '1' } });
        advanceFrame(100);
        expect(screen.getByRole('button', { name: /1AAA.*LÍDER/ })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /2BBB.*—/ })).toBeInTheDocument();
    });

    it('does not invent a grid position for a driver missing from a partial grid', async () => {
        getReplayGrid.mockResolvedValueOnce({ grid_positions: { AAA: 1 } });
        const slider = await load();
        fireEvent.change(slider, { target: { value: '1' } });
        advanceFrame(100);
        expect(screen.getByText(/Algunos pilotos no tienen posición de salida/)).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /—BBB.*—/ })).toBeInTheDocument();
    });

    it('warns and falls back to unadjusted positions if the grid is unavailable', async () => {
        getReplayGrid.mockRejectedValueOnce(new Error('unavailable'));
        const slider = await load();
        await screen.findByText('Parrilla no disponible: posiciones sin ajuste');
        fireEvent.change(slider, { target: { value: '1' } });
        advanceFrame(100);
        expect(screen.getByRole('button', { name: /BBB.*—/ })).toBeInTheDocument();
    });

    it('keeps timing gaps across telemetry block boundaries', async () => {
        getReplayTiming.mockResolvedValueOnce({ timing: {
            AAA: [[0, 1, null]], BBB: [[298, 2, 0.6], [301, 2, 0.7]],
        } });
        deployReplayService.mockImplementation(async (_year, _track, start, end) => ({
            data: [start, start + 1, end - 2, end - 1, end]
                .filter((time, index, values) => time <= end && values.indexOf(time) === index)
                .flatMap((timestamp) => ['AAA', 'BBB'].map((driver) => ({
                    driver, timestamp, x: timestamp, y: timestamp / 2,
                    distance: timestamp * 100 - (driver === 'BBB' ? 50 : 0),
                }))),
        }));
        const slider = await load();
        await screen.findByText('Δ al líder · cronometraje');
        fireEvent.change(slider, { target: { value: '299.9' } });
        fireEvent.click(screen.getByRole('button', { name: 'REPRODUCIR' }));
        await waitFor(() => expect(screen.queryByText('Buffering...')).not.toBeInTheDocument());
        advanceFrame(1000);
        expect(screen.getByRole('button', { name: /BBB.*\+0\.6 s/ })).toBeInTheDocument();
        advanceFrame(1100);
        advanceFrame(1200);
        expect(Number(slider.value)).toBe(300);
        expect(screen.getByRole('button', { name: /BBB.*\+0\.6 s/ })).toBeInTheDocument();
    });

    it('does not reuse a gap from the previous leader and restores it when seeking back', async () => {
        getReplayTiming.mockResolvedValueOnce({ timing: {
            AAA: [[0, 1, null], [2, 2, null], [3, 2, 0.7]],
            BBB: [[0, 2, 0.6], [2, 1, null]],
        } });
        deployReplayService.mockImplementation(async (_year, _track, start, end) => ({
            data: Array.from({ length: 7 }, (_, timestamp) => timestamp)
                .filter((timestamp) => timestamp >= start && timestamp <= end)
                .flatMap((timestamp) => ['AAA', 'BBB'].map((driver) => ({
                    driver, timestamp, x: timestamp, y: timestamp / 2,
                    distance: timestamp * 100 - (driver === 'BBB' ? 50 : 0),
                }))),
        }));
        const slider = await load();
        await screen.findByText('Δ al líder · cronometraje');
        fireEvent.change(slider, { target: { value: '1' } });
        advanceFrame(100);
        expect(screen.getByRole('button', { name: /BBB.*\+0\.6 s/ })).toBeInTheDocument();
        fireEvent.change(slider, { target: { value: '2' } });
        advanceFrame(2000);
        expect(screen.getByRole('button', { name: /1BBB.*LÍDER/ })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /2AAA.*—/ })).toBeInTheDocument();
        fireEvent.change(slider, { target: { value: '3' } });
        advanceFrame(3000);
        expect(screen.getByRole('button', { name: /2AAA.*\+0\.7 s/ })).toBeInTheDocument();
        fireEvent.change(slider, { target: { value: '1' } });
        advanceFrame(5000);
        expect(screen.getByRole('button', { name: /BBB.*\+0\.6 s/ })).toBeInTheDocument();
    });

    it('invalidates other drivers’ old gaps when an unseen car becomes leader', async () => {
        getReplayTiming.mockResolvedValueOnce({ timing: {
            AAA: [[0, 1, null], [50, 3, null]],
            BBB: [[0, 2, 5], [50, 2, 5], [51, 2, 12]],
            CCC: [[0, 3, 8], [50, 1, null]],
        } });
        const slider = await load();
        await screen.findByText('Δ al líder · cronometraje');
        fireEvent.change(slider, { target: { value: '1' } });
        advanceFrame(100);
        expect(screen.getByRole('button', { name: /2BBB.*\+5\.0 s/ })).toBeInTheDocument();
        fireEvent.change(slider, { target: { value: '50' } });
        advanceFrame(200);
        expect(screen.getByRole('button', { name: /2BBB.*—/ })).toBeInTheDocument();
        fireEvent.change(slider, { target: { value: '51' } });
        advanceFrame(300);
        expect(screen.getByRole('button', { name: /2BBB.*\+12\.0 s/ })).toBeInTheDocument();
        fireEvent.change(slider, { target: { value: '1' } });
        advanceFrame(400);
        expect(screen.getByRole('button', { name: /2BBB.*\+5\.0 s/ })).toBeInTheDocument();
    });

    it('expires a gap based on its actual change, not later position updates', async () => {
        getReplayTiming.mockResolvedValueOnce({ timing: {
            AAA: [[0, 1, null]],
            BBB: [[1, 2, 11.529], [20, 3, 11.529], [22, 4, 11.529], [50, 4, 36.843]],
        } });
        deployReplayService.mockImplementation(async () => ({
            data: Array.from({ length: 52 }, (_, timestamp) => timestamp)
                .flatMap((timestamp) => ['AAA', 'BBB'].map((driver) => ({
                    driver, timestamp, x: timestamp, y: timestamp / 2, distance: timestamp * 100,
                }))),
        }));
        const slider = await load();
        await screen.findByText('Δ al líder · cronometraje');
        fireEvent.change(slider, { target: { value: '10' } });
        advanceFrame(100);
        expect(screen.getByRole('button', { name: /2BBB.*≈\+11\.5 s/ })).toBeInTheDocument();
        fireEvent.change(slider, { target: { value: '22' } });
        advanceFrame(200);
        expect(screen.getByRole('button', { name: /4BBB.*—/ })).toBeInTheDocument();
        fireEvent.change(slider, { target: { value: '50' } });
        advanceFrame(300);
        expect(screen.getByRole('button', { name: /4BBB.*\+36\.8 s/ })).toBeInTheDocument();
        fireEvent.change(slider, { target: { value: '10' } });
        advanceFrame(400);
        expect(screen.getByRole('button', { name: /2BBB.*≈\+11\.5 s/ })).toBeInTheDocument();
    });

    it('advances by real elapsed time even when frames arrive slowly', async () => {
        const slider = await load();
        fireEvent.click(screen.getByRole('button', { name: 'REPRODUCIR' }));
        advanceFrame(1000);
        advanceFrame(1500);
        expect(slider).toHaveValue('0.5');
    });

    it('continues playback through a cached block boundary', async () => {
        const slider = await load();
        fireEvent.change(slider, { target: { value: '299.9' } });
        fireEvent.click(screen.getByRole('button', { name: 'REPRODUCIR' }));
        await waitFor(() => expect(deployReplayService).toHaveBeenCalledWith(2024, 'Test', 300, 600));
        await waitFor(() => expect(screen.queryByText('Buffering...')).not.toBeInTheDocument());
        advanceFrame(1000);
        advanceFrame(1100);
        expect(slider).toHaveValue('300');
        expect(screen.getByRole('button', { name: 'PAUSAR' })).toBeInTheDocument();
        advanceFrame(1200);
        advanceFrame(1300);
        expect(Number(slider.value)).toBeGreaterThan(300);
    });
});
