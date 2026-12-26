/*!
 * SF2e Combater
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */
import { SBATTLE_ID } from "../constants.js";

const NON_PLANNABLE_ACTOR_TYPES = new Set(["hazard", "loot"]);

export function isPlannableActor(actor) {
  if (!actor) return false;
  const type = String(actor?.type ?? actor?.document?.type ?? "").toLowerCase();
  if (NON_PLANNABLE_ACTOR_TYPES.has(type)) return false;
  // A starship's square means nothing: its place is a zone, so no Stride or range measured on the map
  // reaches it, and its own turn is played from the bar of SF2e Starship Battle.
  return !globalThis.game?.modules?.get?.(SBATTLE_ID)?.api?.isStarship?.(actor.document ?? actor);
}

export function combatantActor(combatant) {
  return combatant?.actor
    ?? combatant?.token?.actor
    ?? combatant?.token?.object?.actor
    ?? combatant?.tokenDocument?.actor
    ?? combatant?.document?.actor
    ?? null;
}

export function isPlannableCombatant(combatant) {
  return isPlannableActor(combatantActor(combatant));
}
