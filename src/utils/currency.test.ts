import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  FALLBACK_RATES,
  FRANKFURTER_LATEST_URL,
  fetchLiveExchangeRates,
  parseFrankfurterResponse,
} from './currency'

function stubStorage() {
  const store = new Map<string, string>()
  vi.stubGlobal('window', {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    },
    setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
    clearTimeout: (id: ReturnType<typeof setTimeout>) => clearTimeout(id),
  })
  return store
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Frankfurter exchange rates', () => {
  it('points at the current api.frankfurter.dev host (old .app host redirects without CORS)', () => {
    const url = new URL(FRANKFURTER_LATEST_URL)
    expect(url.origin).toBe('https://api.frankfurter.dev')
    expect(url.pathname).toBe('/v1/latest')
    expect(url.searchParams.get('from')).toBe('USD')
    expect(url.searchParams.get('to')).toBe('MXN,EUR')
  })

  it('parses a v1 Frankfurter response', () => {
    const parsed = parseFrankfurterResponse({
      amount: 1,
      base: 'USD',
      date: '2026-12-11',
      rates: { EUR: 0.92421, MXN: 19.9094 },
    })
    expect(parsed).toEqual({
      base: 'USD',
      rates: { USD: 1, MXN: 19.9094, EUR: 0.92421 },
      date: '2026-12-11',
      source: 'frankfurter',
    })
  })

  it.each([
    ['missing rates', { date: '2026-12-11' }],
    ['string rate', { rates: { MXN: '19.9', EUR: 0.92 } }],
    ['zero rate', { rates: { MXN: 0, EUR: 0.92 } }],
    ['null payload', null],
  ])('rejects malformed responses: %s', (_label, payload) => {
    expect(() => parseFrankfurterResponse(payload)).toThrow('Malformed Frankfurter response')
  })

  it('fetches live rates from the new URL and caches them', async () => {
    const store = stubStorage()
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ date: '2026-12-11', rates: { EUR: 0.92421, MXN: 19.9094 } }),
    }))
    vi.stubGlobal('fetch', fetchMock)

    const rates = await fetchLiveExchangeRates()
    expect(fetchMock).toHaveBeenCalledWith(FRANKFURTER_LATEST_URL, expect.anything())
    expect(rates.source).toBe('frankfurter')
    expect(rates.rates.MXN).toBe(19.9094)
    expect(store.size).toBe(1)

    // Second call is served from cache
    await fetchLiveExchangeRates()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('falls back to hardcoded rates when the request fails (e.g. CORS/network error)', async () => {
    stubStorage()
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
    await expect(fetchLiveExchangeRates()).resolves.toEqual(FALLBACK_RATES)
  })
})
