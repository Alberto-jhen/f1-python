import { describe, expect, it } from 'vitest';
import {
    adjustedDistance,
    estimateGapAcrossChunks,
    estimateGapToLeader,
    findSampleIndex,
    findTimingAt,
    getChunkIndex,
    getDrsState,
    gridDistanceOffset,
    includeAdjacentSamples,
    indexDistanceSegments,
    indexTelemetry,
    indexTiming,
    interpolateSample,
    orderEstimatedCars,
} from './replayTelemetry';

describe('replay telemetry', () => {
    const samples = [
        { driver: 'AAA', timestamp: 10, x: 0, y: 10, distance: 100, speed: 200, rpm: 10000, throttle: 20, brake: 0, n_gear: 3, drs: 8 },
        { driver: 'AAA', timestamp: 12, x: 10, y: 20, distance: 140, speed: 240, rpm: 12000, throttle: 80, brake: 1, n_gear: 4, drs: 12 },
        { driver: 'AAA', timestamp: 20, x: 20, y: 30, distance: 180, speed: 100, rpm: 9000, throttle: 30, brake: 0, n_gear: 3, drs: 0 },
    ];

    it('indexes each driver in timestamp order and finds surrounding samples', () => {
        const grouped = indexTelemetry([samples[2], samples[0], samples[1], { driver: 'BBB', timestamp: 5 }, { driver: '', timestamp: 1 }]);
        expect(grouped.AAA.map((row) => row.timestamp)).toEqual([10, 12, 20]);
        expect(grouped.BBB).toHaveLength(1);
        expect(findSampleIndex(grouped.AAA, 9)).toBe(-1);
        expect(findSampleIndex(grouped.AAA, 11)).toBe(0);
        expect(findSampleIndex(grouped.AAA, 20)).toBe(2);
    });

    it('interpolates continuous values but not discrete telemetry', () => {
        expect(interpolateSample(samples, 11)).toMatchObject({
            timestamp: 11, x: 5, y: 15, distance: 120, speed: 220, rpm: 11000,
            throttle: 50, brake: 0, n_gear: 3, drs: 8,
        });
        expect(interpolateSample(samples, 12)).toEqual(samples[1]);
        expect(interpolateSample(samples, 9)).toBeNull();
        expect(interpolateSample(samples, 21)).toBeNull();
        expect(interpolateSample(samples, 15)).toBeNull();
        expect(interpolateSample([{ timestamp: 1, speed: null }, { timestamp: 2, speed: 100 }], 1.5).speed).toBeNull();
    });

    it('estimates the time at which the leader reached the same distance', () => {
        expect(estimateGapToLeader(samples, 0, 110, 11)).toBeCloseTo(0.5);
        expect(estimateGapToLeader(samples, 1, 120, 12)).toBeCloseTo(1);
        expect(estimateGapToLeader(samples, 0, 130, 11)).toBeNull();
        expect(estimateGapToLeader(samples, 1, 90, 12)).toBeNull();
        expect(estimateGapToLeader(samples, 2, 160, 20)).toBeNull();
    });

    it('adjusts distance by the fixed original grid position', () => {
        expect([1, 2, 20].map(gridDistanceOffset)).toEqual([0, 10, 190]);
        expect(adjustedDistance(1000, 20)).toBe(810);
        expect(adjustedDistance(1000, 0)).toBeNull();
        expect(adjustedDistance(1000, undefined)).toBeNull();
        expect(adjustedDistance(null, 1)).toBeNull();
    });

    it('tracks gap changes separately from positions and records each leadership period', () => {
        const raw = {
            AAA: [[5, 2, 3.1], [2, 1, null], [6, 3, 3.1], [8, 3, 4.2], [10, 1, null], [11, 1, null]],
            BAD: [[1, 0, 2]],
        };
        expect(indexTiming(raw)).toEqual({ AAA: [
            [2, 1, null, 2, 2],
            [5, 2, 3.1, 5, null],
            [6, 3, 3.1, 5, null],
            [8, 3, 4.2, 8, null],
            [10, 1, null, 10, 10],
            [11, 1, null, 10, 10],
        ] });
        expect(raw.AAA[0]).toEqual([5, 2, 3.1]);
    });

    it('finds the latest timing event independently of playback direction', () => {
        const events = [[5, 1, null], [20, 2, 3.4], [30, 3, '1 vuelta']];
        expect(findTimingAt(events, 4)).toBeNull();
        expect(findTimingAt(events, 25)).toEqual([20, 2, 3.4]);
        expect(findTimingAt(events, 30)).toEqual([30, 3, '1 vuelta']);
        expect(findTimingAt(events, 5)).toEqual([5, 1, null]);
        expect(findTimingAt(undefined, 10)).toBeNull();
    });

    it('only changes estimated order after a 15 metre advantage and resets without history', () => {
        const cars = (a, b) => [{ driver: 'AAA', distance: a }, { driver: 'BBB', distance: b }];
        const names = (ordered) => ordered.map(({ driver }) => driver);
        expect(names(orderEstimatedCars(cars(100, 110), ['AAA', 'BBB']))).toEqual(['AAA', 'BBB']);
        expect(names(orderEstimatedCars(cars(100, 115), ['AAA', 'BBB']))).toEqual(['AAA', 'BBB']);
        expect(names(orderEstimatedCars(cars(100, 116), ['AAA', 'BBB']))).toEqual(['BBB', 'AAA']);
        expect(names(orderEstimatedCars(cars(100, 110)))).toEqual(['BBB', 'AAA']);
        expect(names(orderEstimatedCars([
            { driver: 'AAA', distance: null }, { driver: 'BBB', distance: 10 },
        ], ['AAA', 'BBB']))).toEqual(['BBB', 'AAA']);
    });

    it('finds a leader crossing in a previously cached block', () => {
        const previous = [{ timestamp: 298, distance: 980 }, { timestamp: 299, distance: 990 }, { timestamp: 300, distance: 1000 }];
        const current = [{ timestamp: 300, distance: 1000 }, { timestamp: 301, distance: 1010 }, { timestamp: 302, distance: 1020 }];
        const chunks = [
            { byDriver: { AAA: current }, distanceSegments: { AAA: indexDistanceSegments(current) } },
            { byDriver: { AAA: previous }, distanceSegments: { AAA: indexDistanceSegments(previous) } },
        ];
        expect(estimateGapAcrossChunks(chunks, 'AAA', 995, 301)).toBeCloseTo(1.5);
        expect(estimateGapAcrossChunks(chunks.slice(0, 1), 'AAA', 995, 301)).toBeNull();
        expect(estimateGapAcrossChunks(chunks, 'AAA', 1015, 301)).toBeNull();
    });

    it('keeps valid distance segments usable when a different sample is inconsistent', () => {
        const points = [
            { timestamp: 0, distance: 0 },
            { timestamp: 1, distance: 10 },
            { timestamp: 2, distance: 9 },
            { timestamp: 3, distance: 20 },
            { timestamp: 4, distance: null },
            { timestamp: 5, distance: 30 },
            { timestamp: 6, distance: 40 },
        ];
        const segments = indexDistanceSegments(points);
        expect(segments).toEqual([{ start: 0, end: 1 }, { start: 2, end: 3 }, { start: 5, end: 6 }]);
        const chunks = [{ byDriver: { AAA: points }, distanceSegments: { AAA: segments } }];
        expect(estimateGapAcrossChunks(chunks, 'AAA', 35, 6)).toBeCloseTo(0.5);
        expect(estimateGapAcrossChunks(chunks, 'AAA', 15, 3)).toBeCloseTo(5 / 11);
        expect(estimateGapAcrossChunks(chunks, 'AAA', 25, 6)).toBeNull();
    });

    it('treats only documented DRS states as known', () => {
        expect([0, 1].map(getDrsState)).toEqual(['Cerrado', 'Cerrado']);
        expect(getDrsState(8)).toBe('Disponible');
        expect([10, 12, 14].map(getDrsState)).toEqual(['Abierto', 'Abierto', 'Abierto']);
        expect(getDrsState(9)).toBeNull();
        expect(getDrsState(null)).toBeNull();
    });

    it('uses the last real block at the inclusive end of the session', () => {
        expect(getChunkIndex(10, 10, 610, 300)).toBe(0);
        expect(getChunkIndex(310, 10, 610, 300)).toBe(1);
        expect(getChunkIndex(610, 10, 610, 300)).toBe(1);
        expect(getChunkIndex(1000, 10, 610, 300)).toBe(1);
    });

    it('adds nearby samples from cached blocks without duplicating boundary points', () => {
        const before = { byDriver: { AAA: [{ timestamp: 9, distance: 90 }] } };
        const chunk = { byDriver: { AAA: samples.slice(0, 2) } };
        const after = { byDriver: { AAA: [{ timestamp: 13, distance: 150 }] } };
        const result = includeAdjacentSamples(chunk, before, after);
        expect(result.byDriver.AAA.map((point) => point.timestamp)).toEqual([9, 10, 12, 13]);
        expect(chunk.byDriver.AAA).toHaveLength(2);
        const invalid = includeAdjacentSamples(chunk, { byDriver: { AAA: [{ timestamp: 9, distance: 200 }] } }, null);
        expect(invalid.byDriver.AAA.map((point) => point.distance)).toEqual([200, 100, 140]);
    });
});
