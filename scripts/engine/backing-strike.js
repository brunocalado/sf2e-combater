/*!
 * SF2e Combater
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */
import { isMeleeStrike } from "./scoring/facts.js";

const BACKING_STRIKE_FILTERS = {
  unarmed: (strike) => strike?.traits?.includes?.("unarmed") === true,
  "ranged-reload-zero": (strike) => strike?.item?.system?.range != null && strike.reload === 0,
  // Any Strike with a range.
  ranged: (strike) => strike?.item?.system?.range != null || Number(strike?.range?.increment) > 0 || strike?.isRanged === true,
};

export function backingStrikeFilterByPreset(preset) {
  return BACKING_STRIKE_FILTERS[preset];
}

function strikeOptions(values) {
  // A stowed weapon's follow-up Strike isn't in hand yet: it can't back a move-and-Strike activity.
  return (Array.isArray(values) ? values : [])
    .filter((strike) => (strike?.source === "strike" || strike?.slug === "strike") && !strike?.requiresDrawnWeaponId);
}

function heldItem(item) {
  const carryType = String(item?.carryType ?? item?.system?.equipped?.carryType ?? "").toLowerCase();
  const handsHeld = Number(item?.handsHeld ?? item?.system?.equipped?.handsHeld);
  return item?.isHeld === true || carryType === "held" || (Number.isFinite(handsHeld) && handsHeld > 0);
}

export function bestReadyStrikeFromOptions(values, filter = null) {
  const strikes = strikeOptions(values)
    .filter((strike) => (typeof filter === "function" ? filter(strike) : true));
  if (!strikes.length) return null;
  return strikes.toSorted((left, right) => (Number(right.averageDamage) || 0) - (Number(left.averageDamage) || 0))[0];
}

export function heldMeleeBackingStrikesFromOptions(values) {
  return strikeOptions(values)
    .filter((strike) => strike?.item?.system?.range == null)
    .filter((strike) => heldItem(strike?.item))
    .slice(0, 2);
}

export function bestReadyStrikeAverageDamageFromOptions(values) {
  const averages = strikeOptions(values)
    .map((strike) => Number(strike.averageDamage))
    .filter((value) => Number.isFinite(value) && value > 0);
  return averages.length ? Math.max(...averages) : null;
}

export function backingStrikeForAction(action, strikeValues) {
  if (!action?.activityProfile?.requiresDistinctTargets && !action?.activityProfile?.requiresBackingStrike) return null;
  // "Make a melee Strike": the knife in hand, even when the pistol hits harder.
  const filter = action.activityProfile.meleeStrikeOnly === true
    ? isMeleeStrike
    : backingStrikeFilterByPreset(action.activityProfile.backingStrikeFilter);
  return bestReadyStrikeFromOptions(strikeValues, filter);
}

export function backingStrikesForAction(action, strikeValues) {
  return action?.activityProfile?.requiresDualBackingStrike
    ? heldMeleeBackingStrikesFromOptions(strikeValues)
    : null;
}
