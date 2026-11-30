import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { deployReplayService, getReplayBounds, getReplayGrid, getReplayTiming, triggerDataIngestion } from '@/service/apiService.ts';
import { useReplayBuffer } from './useReplayBuffer';

vi.mock('@/service/apiService.ts', () => ({
    deployReplayService: vi.fn(),
    getReplayBounds: vi.fn(),
    getReplayGrid: vi.fn(),
    getReplayTiming: vi.fn(),
    triggerDataIngestion: vi.fn(),
}));

function rows(start, end) {
    return [start, end].map((timestamp) => ({
        driver: 'AAA', timestamp, x: timestamp, y: timestamp, distance: timestamp,
    }));
}

function deferred() {
    let resolve;
    let reject;
    const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
    return { promise, resolve, reject };
}

describe('useReplayBuffer', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        getReplayBounds.mockResolvedValue({ start_time: 0, end_time: 1500 });
        getReplayGrid.mockResolvedValue({ grid_positions: { AAA: 1 } });
        getReplayTiming.mockRejectedValue(new Error('unavailable'));
        deployReplayService.mockImplementation(async (_year, _track, start, end) => ({ data: rows(start, end) }));
    });

    it('does not block replay while the grid is loading or mutate telemetry distances', async () => {
        const pending = deferred();
        getReplayGrid.mockReturnValueOnce(pending.promise);
        const { result } = await load();
        expect(result.current.gridStatus).toBe('loading');
        expect(result.current.activeChunk.byDriver.AAA[1].distance).toBe(300);
        await act(async () => { pending.resolve({ grid_positions: { AAA: 3 } }); await pending.promise; });
        expect(result.current.gridStatus).toBe('ready');
        expect(result.current.gridPositions).toEqual({ AAA: 3 });
        expect(result.current.activeChunk.byDriver.AAA[1].distance).toBe(300);
    });

    async function load() {
        const hook = renderHook(() => useReplayBuffer(2024, 'Test'));
        await act(async () => { await hook.result.current.loadInitialData(); });
        return hook;
    }

    it('loads on demand, reuses cached blocks, limits the cache and clamps session end', async () => {
        const { result } = await load();
        expect(result.current.bounds).toEqual({ start_time: 0, end_time: 1500 });
        expect(result.current.referenceChunk.samples[0]).toEqual({ timestamp: 0, x: 0, y: 0 });
        await act(async () => { await result.current.seek(350); });
        expect(result.current.activeIndex).toBe(1);
        await act(async () => { await result.current.seek(20); });
        expect(deployReplayService).toHaveBeenCalledTimes(2);
        for (const time of [650, 950, 1250]) {
            await act(async () => { await result.current.seek(time); });
        }
        expect(result.current.chunks.size).toBe(4);
        await act(async () => { await result.current.seek(2000); });
        expect(result.current.replayTime).toBe(1500);
        expect(result.current.activeIndex).toBe(4);
        expect(deployReplayService).toHaveBeenCalledTimes(5);
    });

    it('keeps the newest seek when older requests finish later', async () => {
        const { result } = await load();
        const first = deferred();
        const second = deferred();
        deployReplayService.mockImplementation((_year, _track, start) => start === 300 ? first.promise : second.promise);
        let firstSeek;
        let secondSeek;
        act(() => { firstSeek = result.current.seek(350); });
        act(() => { secondSeek = result.current.seek(650); });
        expect(result.current.isBuffering).toBe(true);
        await act(async () => { second.resolve({ data: rows(600, 900) }); await secondSeek; });
        expect(result.current.activeIndex).toBe(2);
        expect(result.current.replayTime).toBe(650);
        expect(result.current.isBuffering).toBe(false);
        await act(async () => { first.resolve({ data: rows(300, 600) }); await firstSeek; });
        expect(result.current.activeIndex).toBe(2);
        expect(result.current.activeChunk.index).toBe(2);
        expect(result.current.replayTime).toBe(650);
    });

    it('deduplicates pending requests for the same interval', async () => {
        const { result } = await load();
        const pending = deferred();
        deployReplayService.mockReturnValueOnce(pending.promise);
        let first;
        let second;
        act(() => { first = result.current.seek(350); });
        act(() => { second = result.current.seek(370); });
        expect(deployReplayService).toHaveBeenCalledTimes(2);
        await act(async () => { pending.resolve({ data: rows(300, 600) }); await Promise.all([first, second]); });
        expect(result.current.replayTime).toBe(370);
        expect(result.current.isBuffering).toBe(false);
    });

    it('allows a failed selection to be retried', async () => {
        const { result } = await load();
        const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
        deployReplayService.mockRejectedValueOnce(new Error('network'));
        await act(async () => { await result.current.seek(350); });
        expect(result.current.activeChunk).toBeNull();
        expect(result.current.error).toMatch(/seleccionarlo de nuevo/);
        expect(result.current.isPlaying).toBe(false);
        await act(async () => { await result.current.seek(350); });
        expect(result.current.activeChunk.index).toBe(1);
        expect(result.current.error).toBe('');
        consoleError.mockRestore();
    });

    it('prefetches only once while a request is pending', async () => {
        const { result } = await load();
        const pending = deferred();
        deployReplayService.mockReturnValueOnce(pending.promise);
        act(() => {
            result.current.setReplayTime(240);
            result.current.setIsPlaying(true);
        });
        await waitFor(() => expect(deployReplayService).toHaveBeenCalledTimes(2));
        act(() => result.current.setReplayTime(245));
        act(() => result.current.setReplayTime(250));
        expect(deployReplayService).toHaveBeenCalledTimes(2);
        await act(async () => { pending.resolve({ data: rows(300, 600) }); await pending.promise; });
        await waitFor(() => expect(result.current.isFetchingBackground).toBe(false));
    });

    it('ingests only when session bounds are empty', async () => {
        getReplayBounds.mockResolvedValueOnce({ start_time: 0, end_time: 0 });
        const { result } = await load();
        expect(triggerDataIngestion).toHaveBeenCalledWith(2024, 'Test');
        expect(result.current.isUsingCachedData).toBe(false);
    });

    it('loads the starting grid without ingesting cached telemetry', async () => {
        const { result } = await load();
        await waitFor(() => expect(result.current.gridStatus).toBe('ready'));
        expect(result.current.gridPositions).toEqual({ AAA: 1 });
        expect(getReplayGrid).toHaveBeenCalledWith(2024, 'Test', expect.any(AbortSignal));
        expect(triggerDataIngestion).not.toHaveBeenCalled();
    });

    it('keeps replay available when the grid request fails', async () => {
        getReplayGrid.mockRejectedValueOnce(new Error('unavailable'));
        const { result } = await load();
        await waitFor(() => expect(result.current.gridStatus).toBe('unavailable'));
        expect(result.current.activeChunk.index).toBe(0);
    });

    it('does not apply a stale grid response after a reload', async () => {
        const pending = deferred();
        getReplayGrid.mockReturnValueOnce(pending.promise).mockResolvedValueOnce({ grid_positions: { AAA: 2 } });
        const { result } = await load();
        expect(result.current.gridStatus).toBe('loading');
        await act(async () => { await result.current.loadInitialData(); });
        await waitFor(() => expect(result.current.gridPositions).toEqual({ AAA: 2 }));
        await act(async () => { pending.resolve({ grid_positions: { AAA: 1 } }); await pending.promise; });
        expect(result.current.gridPositions).toEqual({ AAA: 2 });
    });

    it('loads timing asynchronously and ignores stale results after a reload', async () => {
        const pending = deferred();
        getReplayTiming.mockReturnValueOnce(pending.promise)
            .mockResolvedValueOnce({ timing: { AAA: [[20, 2, 3.1], [1, 1, null]] } });
        const { result } = await load();
        expect(result.current.timingStatus).toBe('loading');
        expect(result.current.activeChunk.index).toBe(0);
        await act(async () => { await result.current.loadInitialData(); });
        await waitFor(() => expect(result.current.timingStatus).toBe('ready'));
        expect(result.current.timing.AAA).toEqual([[1, 1, null, 1, 1], [20, 2, 3.1, 20, null]]);
        await act(async () => { pending.resolve({ timing: { AAA: [[1, 9, null]] } }); await pending.promise; });
        expect(result.current.timing.AAA[0][1]).toBe(1);
    });

    it('loads the preceding block after a seek without re-requesting cached history', async () => {
        const { result } = await load();
        await act(async () => { await result.current.seek(650); });
        await waitFor(() => expect(result.current.chunks.has(1)).toBe(true));
        expect(deployReplayService).toHaveBeenCalledWith(2024, 'Test', 600, 900);
        expect(deployReplayService).toHaveBeenCalledWith(2024, 'Test', 300, 600);
        const calls = deployReplayService.mock.calls.length;
        await act(async () => { await result.current.seek(670); });
        expect(deployReplayService).toHaveBeenCalledTimes(calls);
    });

    it('splits responses that reach the backend row limit and removes duplicate boundary samples', async () => {
        const many = Array.from({ length: 20000 }, (_, index) => ({ driver: 'AAA', timestamp: index / 100 }));
        deployReplayService.mockImplementation(async (_year, _track, start, end) => ({
            data: start === 0 && end === 300 ? many : rows(start, end),
        }));
        const { result } = await load();
        expect(deployReplayService).toHaveBeenCalledTimes(3);
        expect(result.current.activeChunk.byDriver.AAA.map((point) => point.timestamp)).toEqual([0, 150, 300]);
    });

    it('accepts an empty half when splitting a dense interval', async () => {
        const many = Array.from({ length: 20000 }, (_, index) => ({ driver: 'AAA', timestamp: index / 200 }));
        deployReplayService.mockImplementation(async (_year, _track, start, end) => {
            if (start === 0 && end === 300) return { data: many };
            if (start === 150) throw new Error('No telemetry data found for this time chunk in this race');
            return { data: rows(start, end) };
        });
        const { result } = await load();
        expect(result.current.error).toBe('');
        expect(result.current.activeChunk.byDriver.AAA.map((point) => point.timestamp)).toEqual([0, 150]);
    });
});
