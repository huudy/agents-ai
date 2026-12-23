import type { LegalPack } from '../types.js'

/**
 * Acts relevant to driving instructors and driving-licence candidates (category B focus).
 * ELI ids verified against https://api.sejm.gov.pl/eli on 2026-12-21.
 */
export const DRIVING_PACK: LegalPack = {
  id: 'driving',
  title: 'Prawo jazdy: kierowcy, kursanci, instruktorzy',
  sources: [
    {
      id: 'ukp',
      eli: 'DU/2011/151',
      title: 'Ustawa o kierujących pojazdami',
      citeName: 'ustawy o kierujących pojazdami',
      unit: 'art',
      aliases: [/kieruj[aą]c\w* pojazdami/i],
    },
    {
      id: 'prd',
      eli: 'DU/1997/602',
      title: 'Prawo o ruchu drogowym',
      citeName: 'ustawy – Prawo o ruchu drogowym',
      unit: 'art',
      aliases: [/prawo? o ruchu drogowym/i, /ruchu drogowym/i],
    },
    {
      id: 'szkolenie',
      eli: 'DU/2016/280',
      title:
        'Rozporządzenie w sprawie szkolenia osób ubiegających się o uprawnienia do kierowania pojazdami, instruktorów i wykładowców',
      citeName:
        'rozporządzenia w sprawie szkolenia osób ubiegających się o uprawnienia do kierowania pojazdami',
      unit: 'par',
      aliases: [/szkoleni\w* os[óo]b ubiegaj/i],
    },
    {
      id: 'egzaminowanie',
      eli: 'DU/2023/2659',
      title:
        'Rozporządzenie w sprawie egzaminowania osób ubiegających się o uprawnienia do kierowania pojazdami',
      citeName:
        'rozporządzenia w sprawie egzaminowania osób ubiegających się o uprawnienia do kierowania pojazdami',
      unit: 'par',
      aliases: [/egzaminowani/i],
    },
    {
      id: 'instruktorzy',
      eli: 'DU/2019/1200',
      title: 'Rozporządzenie w sprawie uzyskiwania uprawnień przez instruktorów i wykładowców',
      citeName: 'rozporządzenia w sprawie uzyskiwania uprawnień przez instruktorów i wykładowców',
      unit: 'par',
      aliases: [/uzyskiwania uprawnie[ńn] przez instruktor/i],
    },
    {
      id: 'znaki',
      eli: 'DU/2002/1393',
      title: 'Rozporządzenie w sprawie znaków i sygnałów drogowych',
      citeName: 'rozporządzenia w sprawie znaków i sygnałów drogowych',
      unit: 'par',
      aliases: [/znak[óo]w i sygna[łl][óo]w/i],
    },
    {
      id: 'warunki-techniczne',
      eli: 'DU/2003/262',
      title:
        'Rozporządzenie w sprawie warunków technicznych pojazdów oraz zakresu ich niezbędnego wyposażenia',
      citeName:
        'rozporządzenia w sprawie warunków technicznych pojazdów oraz zakresu ich niezbędnego wyposażenia',
      unit: 'par',
      aliases: [/warunk[óo]w technicznych pojazd[óo]w/i],
    },
  ],
}
