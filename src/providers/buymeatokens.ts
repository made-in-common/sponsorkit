import type { Provider, SponsorkitConfig, Sponsorship } from '../types.ts'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'

const requiredHeaders = ['date_utc', 'amount', 'currency', 'supporter_label'] as const
type PaymentRow = Record<typeof requiredHeaders[number], string> & Partial<Record<'payment_method' | 'provider_reference', string>>

export const BuyMeATokensProvider: Provider = {
  name: 'buymeatokens',
  fetchSponsors(config) {
    if (config.mode === 'sponsees') {
      console.warn('[sponsorkit] BuyMeATokens provider does not support `mode: "sponsees"`')
      return Promise.resolve([])
    }

    return fetchBuyMeATokensSponsors(config.buymeatokens)
  },
}

export async function fetchBuyMeATokensSponsors(
  options: SponsorkitConfig['buymeatokens'] = {},
  now = Date.now(),
): Promise<Sponsorship[]> {
  const { dataFile, tipEffectivity = 30 } = options
  if (!dataFile)
    throw new Error('BuyMeATokens payment history CSV path is required')
  if (!Number.isFinite(tipEffectivity) || tipEffectivity < 0)
    throw new Error('BuyMeATokens tipEffectivity must be a non-negative number')

  const csv = await readFile(dataFile, 'utf8')
  const { parseString } = await import('@fast-csv/parse')
  const rows = await new Promise<PaymentRow[]>((resolve, reject) => {
    const payments: PaymentRow[] = []
    let validHeaders = false
    parseString(csv.replace(/^\uFEFF/, ''), { headers: true, ignoreEmpty: true, trim: true })
      .on('headers', (headers: string[]) => {
        validHeaders = requiredHeaders.every(header => headers.includes(header))
        if (!validHeaders)
          reject(new Error('Invalid BuyMeATokens payment history CSV headers'))
      })
      .on('data', row => payments.push(row))
      .on('error', () => reject(new Error('Could not parse BuyMeATokens payment history CSV')))
      .on('end', () => {
        if (validHeaders)
          resolve(payments)
        else
          reject(new Error('Invalid BuyMeATokens payment history CSV headers'))
      })
  })

  return paymentsToSponsors(rows, tipEffectivity, now)
}

function paymentsToSponsors(rows: PaymentRow[], tipEffectivity: number, now: number): Sponsorship[] {
  const occurrences = new Map<string, number>()

  return rows.flatMap<Sponsorship>((row) => {
    const name = row.supporter_label?.trim()
    const amount = Number(row.amount)
    const paidAt = Date.parse(row.date_utc)
    if (!name || name.toLowerCase() === 'anonymous' || row.currency !== 'USD')
      return []
    if (!Number.isFinite(amount) || amount <= 0 || !Number.isFinite(paidAt) || paidAt > now)
      return []

    const expires = tipEffectivity ? paidAt + tipEffectivity * 24 * 60 * 60 * 1000 : undefined
    // Derive an opaque ID from the payment fields, not its position in an export.
    const paymentIdentity = JSON.stringify([
      row.payment_method || '',
      row.provider_reference || '',
      paidAt,
      amount,
      row.currency,
      name,
    ])
    const key = createHash('sha256').update(paymentIdentity).digest('hex')
    // Identical rows without unique identifiers cannot be distinguished; keep each payment separate.
    const occurrence = (occurrences.get(key) || 0) + 1
    occurrences.set(key, occurrence)

    return [{
      sponsor: {
        type: 'User',
        // The export has display names, not account identifiers. Never expose payment references.
        login: `buymeatokens-payment-${key}${occurrence > 1 ? `-${occurrence}` : ''}`,
        name,
        avatarUrl: '',
      },
      monthlyDollars: expires === undefined || expires >= now ? amount : -1,
      privacyLevel: 'PUBLIC',
      createdAt: new Date(paidAt).toISOString(),
      expireAt: expires === undefined ? undefined : new Date(expires).toISOString(),
      isOneTime: true,
      provider: 'buymeatokens',
    }]
  })
}
