import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, fetchDriverProfile, fetchSeasonForecast, fetchEventRaceDate } from './apiService';
import type { DriverProfile } from './apiService';

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('fetchSeasonForecast', () => {
    it('requests the season projection endpoint and returns its response', async () => {
        const forecast = { year: 2026, standings: [] };
        const fetchMock = vi.fn().mockResolvedValue({
            ok: true,
            json: vi.fn().mockResolvedValue(forecast),
        });
        vi.stubGlobal('fetch', fetchMock);

        await expect(fetchSeasonForecast(2026)).resolves.toEqual(forecast);

        expect(fetchMock).toHaveBeenCalledWith(
            expect.stringMatching(/\/predict\/season\/2026$/),
            { signal: undefined }
        );
    });

    it('surfaces the API error detail when the request fails', async () => {
        const fetchMock = vi.fn().mockResolvedValue({
            ok: false,
            json: vi.fn().mockResolvedValue({ detail: 'No season projection available' }),
        });
        vi.stubGlobal('fetch', fetchMock);

        await expect(fetchSeasonForecast(2026)).rejects.toThrow('No season projection available');
    });
});

describe('fetchDriverProfile', () => {
    it('returns the driver profile for HTTP 200', async () => {
        const profile: DriverProfile = {
            name: 'Lewis Hamilton',
            acronym: 'HAM',
            team: 'Ferrari',
            team_color: '#DC0000',
            country: 'GBR',
            image: null,
        };
        const fetchMock = vi.fn().mockResolvedValue({
            ok: true,
            status: 200,
            json: vi.fn().mockResolvedValue(profile),
        });
        vi.stubGlobal('fetch', fetchMock);
        await expect(fetchDriverProfile(44)).resolves.toEqual(profile);

        expect(fetchMock).toHaveBeenCalledWith(
            expect.stringMatching(/\/driver\/profile\/44$/),
        );
    });

    it('throws an ApiError with status and detail for HTTP 400', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
            ok: false,
            status: 400,
            json: vi.fn().mockResolvedValue({ detail: 'El número de piloto debe ser positivo' }),
        }));

        const result = fetchDriverProfile(0);
        await expect(result).rejects.toBeInstanceOf(ApiError);
        await expect(result).rejects.toMatchObject({
            name: 'ApiError',
            status: 400,
            message: 'El número de piloto debe ser positivo',
        });
    });

    it('throws an ApiError with status and detail for HTTP 404', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
            ok: false,
            status: 404,
            json: vi.fn().mockResolvedValue({ detail: 'No se encontraron datos para el piloto' }),
        }));

        await expect(fetchDriverProfile(999)).rejects.toMatchObject({
            name: 'ApiError',
            status: 404,
            message: 'No se encontraron datos para el piloto',
        });
    });

    it('throws an ApiError with status and detail for HTTP 500', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
            ok: false,
            status: 500,
            json: vi.fn().mockResolvedValue({ detail: 'Error interno al obtener el perfil del piloto' }),
        }));

        await expect(fetchDriverProfile(44)).rejects.toMatchObject({
            name: 'ApiError',
            status: 500,
            message: 'Error interno al obtener el perfil del piloto',
        });
    });

    it('preserves HTTP 502 for an OpenF1 request failure', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
            ok: false,
            status: 502,
            json: vi.fn().mockResolvedValue({ detail: 'Error al consultar los datos del piloto en OpenF1' }),
        }));

        await expect(fetchDriverProfile(44)).rejects.toMatchObject({
            status: 502,
            message: 'Error al consultar los datos del piloto en OpenF1',
        });
    });

    it('preserves HTTP 504 for an OpenF1 timeout', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
            ok: false,
            status: 504,
            json: vi.fn().mockResolvedValue({ detail: 'OpenF1 ha tardado demasiado en responder' }),
        }));

        await expect(fetchDriverProfile(44)).rejects.toMatchObject({
            status: 504,
            message: 'OpenF1 ha tardado demasiado en responder',
        });
    });

    it('uses the HTTP 400 fallback when detail is missing', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
            ok: false,
            status: 400,
            json: vi.fn().mockResolvedValue({}),
        }));

        await expect(fetchDriverProfile(0)).rejects.toMatchObject({
            status: 400,
            message: 'El número de piloto no es válido',
        });
    });

    it('uses the HTTP 404 fallback when the error body is null', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
            ok: false,
            status: 404,
            json: vi.fn().mockResolvedValue(null),
        }));

        await expect(fetchDriverProfile(999)).rejects.toMatchObject({
            status: 404,
            message: 'No se encontró el perfil del piloto',
        });
    });

    it('uses the HTTP 500 fallback when the error body is not JSON', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
            ok: false,
            status: 500,
            json: vi.fn().mockRejectedValue(new SyntaxError('Invalid JSON')),
        }));

        await expect(fetchDriverProfile(44)).rejects.toMatchObject({
            status: 500,
            message: 'Error interno al obtener el perfil del piloto',
        });
    });

    it('preserves HTTP 422 and handles a structured FastAPI validation detail', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
            ok: false,
            status: 422,
            json: vi.fn().mockResolvedValue({ detail: [{ msg: 'Input should be a valid integer' }] }),
        }));

        await expect(fetchDriverProfile('hamilton')).rejects.toMatchObject({
            status: 422,
            message: 'Error al obtener el perfil del piloto',
        });
    });

    it('propagates network failures without inventing an HTTP status', async () => {
        const error = new TypeError('Failed to fetch');
        vi.stubGlobal('fetch', vi.fn().mockRejectedValue(error));

        await expect(fetchDriverProfile(44)).rejects.toBe(error);
    });
});

describe('fetchEventRaceDate', () => {
    it('requests the specified event and returns the response data', async () => {
        const raceDate = {
            year: 2024,
            event: 'Monaco Grand Prix',
            date: '2024-05-26',
        };
        const fetchMock = vi.fn().mockResolvedValue({
            ok: true,
            status: 200,
            json: vi.fn().mockResolvedValue(raceDate),
        });
        vi.stubGlobal('fetch', fetchMock);

        const result = await fetchEventRaceDate(2024, 'Monaco Grand Prix');

        expect(fetchMock).toHaveBeenCalledTimes(1);

        const url = new URL(fetchMock.mock.calls[0][0]);
        expect(url.pathname).toBe('/events/date');
        expect(url.searchParams.get('year')).toBe('2024');
        expect(url.searchParams.get('event_name')).toBe('Monaco Grand Prix');

        expect(result).toEqual(raceDate);
    });

    it('returns null when the HTTP response is not ok', async () => {
        const jsonMock = vi.fn();
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
            ok: false,
            status: 500,
            json: jsonMock,
        }));
        const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

        await expect(fetchEventRaceDate(2024, 'Monaco Grand Prix')).resolves.toBeNull();

        expect(jsonMock).not.toHaveBeenCalled();
        expect(consoleError).toHaveBeenCalledWith(
            'Fetch error: ',
            new Error('Error al obtener la fecha del evento'),
        );
    });

    it('returns null when fetch rejects with a network error', async () => {
        const error = new TypeError('Failed to fetch');
        vi.stubGlobal('fetch', vi.fn().mockRejectedValue(error));
        const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

        await expect(fetchEventRaceDate(2024, 'Monaco Grand Prix')).resolves.toBeNull();

        expect(consoleError).toHaveBeenCalledWith('Fetch error: ', error);
    });
});
