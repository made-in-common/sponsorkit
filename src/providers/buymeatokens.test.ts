import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { fetchBuyMeATokensSponsors } from './buymeatokens.ts'

const header = 'date_utc,amount,currency,payment_method,supporter_label,provider_reference'
const now = Date.parse('2026-12-01T00:00:00Z')
const directories: string[] = []

afterEach(async () => {
  await Promise.all(directories.splice(0).map(directory => rm(directory, { recursive: true, force: true })))
})

async function createCsv(lines: string[], headers = header) {
  const directory = await mkdtemp(join(tmpdir(), 'sponsorkit-buymeatokens-'))
  directories.push(directory)
  const dataFile = join(directory, 'payments.csv')
  await writeFile(dataFile, `\uFEFF${[headers, ...lines].join('\r\n')}\r\n`)
  return dataFile
}

describe('buymeatokens payment history provider', () => {
  it('imports named USD payments, preserves quoted names and never exposes payment references', async () => {
    const dataFile = await createCsv([
      '2026-11-01T00:00:00Z,12.50,USD,stripe,"Ada, ""dev""",cs_live_private_reference',
      '2026-11-03T00:00:00Z,5.00,USD,paypal,"Ada, ""dev""",paypal_private_reference',
      '2026-11-03T00:00:00Z,2.00,USD,paypal,anonymous,anonymous_reference',
      '2026-11-03T00:00:00Z,10.00,USDC,usdc_base,Other,unsupported_reference',
      '2026-11-03T00:00:00Z,-5.00,USD,paypal,Invalid,invalid_reference',
    ])

    const sponsors = await fetchBuyMeATokensSponsors({ dataFile }, now)
    expect(sponsors).toHaveLength(2)
    expect(sponsors[0]).toMatchObject({
      sponsor: { name: 'Ada, "dev"', avatarUrl: '' },
      monthlyDollars: 12.5,
      createdAt: '2026-11-01T00:00:00.000Z',
      expireAt: '2026-12-01T00:00:00.000Z',
      privacyLevel: 'PUBLIC',
      isOneTime: true,
      provider: 'buymeatokens',
    })
    expect(sponsors[1].sponsor.name).toBe(sponsors[0].sponsor.name)
    expect(sponsors[1].sponsor.login).not.toBe(sponsors[0].sponsor.login)
    expect(sponsors[1].monthlyDollars).toBe(5)
    expect(JSON.stringify(sponsors)).not.toContain('private_reference')
    expect(sponsors[0]).not.toHaveProperty('raw')
  })

  it('preserves opaque payment logins when exports are reordered', async () => {
    const rows = [
      '2026-11-03T00:00:00Z,5.00,USD,stripe,Ada,stripe_private_reference',
      '2026-11-03T00:00:00Z,5.00,USD,paypal,Ada,paypal_private_reference',
      '2026-11-03T00:00:00Z,6.00,USD,paypal,Ada,',
      '2026-11-03T00:00:00Z,6.00,USD,paypal,Ada,',
    ]
    const original = await fetchBuyMeATokensSponsors({ dataFile: await createCsv(rows) }, now)
    const reordered = await fetchBuyMeATokensSponsors({ dataFile: await createCsv([...rows].reverse()) }, now)
    const logins = (sponsors: typeof original) => sponsors.map(s => s.sponsor.login).sort()

    expect(new Set(logins(original)).size).toBe(4)
    expect(logins(reordered)).toEqual(logins(original))
    expect(reordered[3].sponsor.login).toBe(original[0].sponsor.login)
    expect(reordered[2].sponsor.login).toBe(original[1].sponsor.login)
    expect(JSON.stringify(original)).not.toContain('private_reference')
  })

  it('expires old one-time payments without treating them as subscriptions', async () => {
    const dataFile = await createCsv([
      '2026-10-31T00:00:00Z,20.00,USD,stripe,Ada,ref',
    ])
    const sponsors = await fetchBuyMeATokensSponsors({ dataFile }, now)
    expect(sponsors[0].monthlyDollars).toBe(-1)
    expect(sponsors[0].isOneTime).toBe(true)
    const retained = await fetchBuyMeATokensSponsors({ dataFile, tipEffectivity: 0 }, now)
    expect(retained[0].monthlyDollars).toBe(20)
    expect(retained[0].expireAt).toBeUndefined()
  })

  it('accepts an empty export but rejects an unrelated CSV or missing file path', async () => {
    const emptyFile = await createCsv([])
    expect(await fetchBuyMeATokensSponsors({ dataFile: emptyFile }, now)).toEqual([])
    const invalidFile = await createCsv(['Ada,10'], 'name,total')
    await expect(fetchBuyMeATokensSponsors({ dataFile: invalidFile }, now))
      .rejects
      .toThrow('Invalid BuyMeATokens payment history CSV headers')
    await expect(fetchBuyMeATokensSponsors()).rejects.toThrow('CSV path is required')
  })
})
