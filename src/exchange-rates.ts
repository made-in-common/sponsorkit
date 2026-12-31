import { $fetch } from 'ofetch'

export interface ExchangeRate {
  /** Value of one unit of the currency in USD */
  inverseRate: number
}

/** Rates against USD, keyed by lowercase currency code */
export type ExchangeRates = Record<string, ExchangeRate>

/**
 * Fetches USD exchange rates from FloatRates. When it is unavailable, falls back to the
 * ECB reference rates (about 30 currencies), but only if they cover every given currency.
 */
export async function fetchExchangeRates(currencies: Iterable<string>): Promise<ExchangeRates> {
  try {
    return await $fetch<ExchangeRates>('https://www.floatrates.com/daily/usd.json', { timeout: 5000 })
  }
  catch (error) {
    const fallback = await fetchEcbRates().catch(() => undefined)
    const isCovered = fallback && [...currencies].every(currency => currency === 'USD' || fallback[currency.toLowerCase()])
    if (!isCovered)
      throw error
    return fallback
  }
}

async function fetchEcbRates(): Promise<ExchangeRates> {
  const { rates } = await $fetch<{ rates: Record<string, number> }>(
    'https://allratestoday.com/api/compat/frankfurter/latest?base=USD',
    { timeout: 5000 },
  )
  return Object.fromEntries(
    Object.entries(rates)
      .filter(([, rate]) => Number.isFinite(rate) && rate > 0)
      .map(([code, rate]) => [code.toLowerCase(), { inverseRate: 1 / rate }]),
  )
}
