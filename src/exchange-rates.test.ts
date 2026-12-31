import { $fetch } from 'ofetch'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchExchangeRates } from './exchange-rates.ts'

vi.mock('ofetch', () => ({ $fetch: vi.fn() }))

const fetchMock = vi.mocked($fetch as unknown as (url: string) => Promise<unknown>)

describe('fetchExchangeRates', () => {
  beforeEach(() => {
    fetchMock.mockReset()
  })

  it('uses FloatRates when it is available', async () => {
    fetchMock.mockResolvedValueOnce({ eur: { inverseRate: 1.25 } })

    expect(await fetchExchangeRates(['EUR'])).toEqual({ eur: { inverseRate: 1.25 } })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('falls back to the ECB rates', async () => {
    fetchMock.mockRejectedValueOnce(new Error('down'))
    fetchMock.mockResolvedValueOnce({ rates: { EUR: 0.8 } })

    expect(await fetchExchangeRates(['USD', 'EUR'])).toEqual({ eur: { inverseRate: 1.25 } })
  })

  it('keeps the original error when a currency is not covered', async () => {
    fetchMock.mockRejectedValueOnce(new Error('down'))
    fetchMock.mockResolvedValueOnce({ rates: { EUR: 0.8 } })

    await expect(fetchExchangeRates(['EUR', 'UAH'])).rejects.toThrow('down')
  })

  it.each([0, -1, null, '0.8'])('keeps the original error when the backup rate is %j', async (rate) => {
    fetchMock.mockRejectedValueOnce(new Error('down'))
    fetchMock.mockResolvedValueOnce({ rates: { EUR: rate } })

    await expect(fetchExchangeRates(['EUR'])).rejects.toThrow('down')
  })

  it('keeps the original error when both sources fail', async () => {
    fetchMock.mockRejectedValueOnce(new Error('down'))
    fetchMock.mockRejectedValueOnce(new Error('also down'))

    await expect(fetchExchangeRates(['EUR'])).rejects.toThrow('down')
  })
})
