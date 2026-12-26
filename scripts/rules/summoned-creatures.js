/*!
 * SF2e Combater
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */
export function summonIdentity(actor) {
  const traits = actor?.system?.traits?.value ?? [];
  return { summoned: Array.from(traits).includes("summoned") };
}

// A minion has 2 actions a turn and no reactions, whoever it serves: a summoned creature, a companion.
export function isMinion(actor) {
  return Array.from(actor?.system?.traits?.value ?? []).includes("minion");
}
