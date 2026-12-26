/*!
 * SF2e Combater
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */
export const UTILITY_SPELL_TACTICS = [
  {
    slug: "telekinetic-hand",
    role: "exploration-utility",
    targetModel: "object",
    combatUse: "browse-only",
    executable: "open-item",
    confidence: "high",
    reasons: ["Object-only manipulation is useful to Browse, but not an Auto-fill combat plan."],
  },
];

export const UTILITY_SPELLS = UTILITY_SPELL_TACTICS;
