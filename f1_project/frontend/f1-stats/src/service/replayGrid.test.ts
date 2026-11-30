import { afterEach, describe, expect, it, vi } from 'vitest';
import { getReplayGrid, getReplayTiming } from './apiService';

afterEach(() => vi.unstubAllGlobals());

describe('getReplayGrid', () => {
    it('requests the starting grid for the selected event', async () => {
        const response = { grid_positions: { AAA: 1, BBB: 2 } };
        const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => response });
        vi.stubGlobal('fetch', fetchMock);
        const controller = new AbortController();

        await expect(getReplayGrid(2024, 'Test Grand Prix', controller.signal)).resolves.toEqual(response);
        expect(fetchMock).toHaveBeenCalledWith(
            expect.stringMatching(/\/service\/replay\/2024\/Test%20Grand%20Prix\/grid$/),
            { signal: controller.signal },
        );
    });

    it('reports when the grid is unavailable', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false }));
        await expect(getReplayGrid(2024, 'Test')).rejects.toThrow('No se pudo obtener la parrilla de salida');
    });
});

describe('getReplayTiming', () => {
    it('requests the encoded event timing with an abort signal', async () => {
        const response = { timing: { AAA: [[1, 1, null]] } };
        const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => response });
        vi.stubGlobal('fetch', fetchMock);
        const controller = new AbortController();
        await expect(getReplayTiming(2024, 'Test Grand Prix', controller.signal)).resolves.toEqual(response);
        expect(fetchMock).toHaveBeenCalledWith(
            expect.stringMatching(/\/service\/replay\/2024\/Test%20Grand%20Prix\/timing$/),
            { signal: controller.signal },
        );
    });
});
