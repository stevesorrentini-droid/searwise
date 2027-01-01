/**
 * The real screenshots of the app (public/screens, example kitchen with example numbers), with the
 * alt text that says what each one shows. Shown on the homepage's job sections, pricing and the
 * MarketMan comparison.
 */
export const SCREENS = {
  priceTheMenu: {
    src: '/screens/price-the-menu.png',
    w: 576,
    h: 888,
    alt: 'Searwise costing a plate: each ingredient after yield, the plate cost and the price to charge at the target food cost %',
  },
  countByVoice: {
    src: '/screens/count-by-voice.png',
    w: 868,
    h: 620,
    alt: 'Searwise inventory count: ingredients by storage area with full cases, loose amounts and the count value',
  },
  seeWhatsMissing: {
    src: '/screens/see-whats-missing.png',
    w: 836,
    h: 330,
    alt: 'Searwise variance: what each ingredient used against what the plates sold explain',
  },
} as const;

export type Screen = (typeof SCREENS)[keyof typeof SCREENS];
