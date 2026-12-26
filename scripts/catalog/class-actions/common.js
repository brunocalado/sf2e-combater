/*!
 * SF2e Combater
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */
export const COMMON_ACTIONS = [
  {
    slug: 'battle-medicine',
    role: 'healing',
    targetingProfile: {
      ally: true,
      self: true,
      reach: true,
    },
    activityProfile: {
      requiresFreeHand: true,
    },
    executable: 'pf2e-action',
    confidence: 'high',
  },
  {
    slug: 'overwhelming-energy',
    role: 'setup',
    executable: 'open-item',
    confidence: 'high',
    activityProfile: {
      includes: ['setup'],
      spellBuff: true,
    },
    targetingProfile: {
      self: true,
    },
    setupFor: ['spell', 'damage'],
  },
  {
    slug: 'hunt-prey',
    role: 'setup',
    activityProfile: {
      includes: ['setup'],
      targetMark: 'hunted-prey',
    },
    targetingProfile: {
      enemy: true,
    },
    setupFor: ['strike', 'damage'],
    executable: 'open-item',
    confidence: 'high',
  },
];
