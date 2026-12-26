/*!
 * SF2e Combater
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */
export const CANTRIP_TACTICS = [
  {
    slug: "electric-arc",
    role: "damage",
    save: "reflex",
    targetModel: "two-enemies",
    damageTypes: ["electricity"],
    executable: "open-item",
    confidence: "high",
  },
  {
    slug: "shield",
    role: "defense",
    targetModel: "self",
    executable: "open-item",
    confidence: "high",
  },
];

export const CANTRIPS = CANTRIP_TACTICS;
