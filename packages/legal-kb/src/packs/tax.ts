import type { LegalPack } from '../types.js'

/**
 * Tax law for sole traders (JDG) and companies: income taxes, VAT, procedure, social security.
 * ELI ids verified against https://api.sejm.gov.pl/eli on 2026-12-23.
 */
export const TAX_PACK: LegalPack = {
  id: 'tax',
  title: 'Podatki JDG i spółek',
  sources: [
    {
      id: 'pit',
      eli: 'DU/1991/350',
      title: 'Ustawa o podatku dochodowym od osób fizycznych',
      citeName: 'ustawy o podatku dochodowym od osób fizycznych',
      unit: 'art',
      aliases: [/podatku dochodowym od os[óo]b fizycznych/i, /\bupdof\b/i, /\bustaw\w* o PIT\b/i],
    },
    {
      id: 'cit',
      eli: 'DU/1992/86',
      title: 'Ustawa o podatku dochodowym od osób prawnych',
      citeName: 'ustawy o podatku dochodowym od osób prawnych',
      unit: 'art',
      aliases: [/podatku dochodowym od os[óo]b prawnych/i, /\bupdop\b/i, /\bustaw\w* o CIT\b/i],
    },
    {
      id: 'vat',
      eli: 'DU/2004/535',
      title: 'Ustawa o podatku od towarów i usług',
      citeName: 'ustawy o podatku od towarów i usług',
      unit: 'art',
      aliases: [/podatku od towar[óo]w i us[łl]ug/i, /\bustaw\w* o VAT\b/i],
    },
    {
      id: 'op',
      eli: 'DU/1997/926',
      title: 'Ordynacja podatkowa',
      citeName: 'ustawy – Ordynacja podatkowa',
      unit: 'art',
      aliases: [/ordynacj\w* podatkow/i],
    },
    {
      id: 'ryczalt',
      eli: 'DU/1998/930',
      title: 'Ustawa o zryczałtowanym podatku dochodowym od niektórych przychodów',
      citeName:
        'ustawy o zryczałtowanym podatku dochodowym od niektórych przychodów osiąganych przez osoby fizyczne',
      unit: 'art',
      aliases: [/zrycza[łl]towanym podatku/i],
    },
    {
      id: 'sus',
      eli: 'DU/1998/887',
      title: 'Ustawa o systemie ubezpieczeń społecznych',
      citeName: 'ustawy o systemie ubezpieczeń społecznych',
      unit: 'art',
      aliases: [/systemie ubezpiecze[ńn] spo[łl]ecznych/i],
    },
  ],
}
