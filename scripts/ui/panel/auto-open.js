/*!
 * SF2e Combater
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */
import { collectionValues } from "../../foundry-data.js";
import { combatantActor, isPlannableActor } from "../../rules/actor-eligibility.js";

export function ownsCombatant(combat, user) {
  return collectionValues(combat?.combatants).some((combatant) => {
    const actor = combatantActor(combatant);
    return isPlannableActor(actor) && actor.testUserPermission(user, "OWNER");
  });
}

// Whose turns the panel stays away from when it opens by itself.
// GM, "auto-open only on NPC turns": a turn of a player-owned creature (PC, companion) is
// the players' to plan. Player, "auto-open only on my turns": any turn of a creature they don't own.
// A player with no creature in the encounter has nothing to plan: every turn.
// The panel this opened is put away on a skipped turn; one the user opened themselves stays.
export function autoOpenSkipsTurn(combat, user, { npcTurnsOnly = false, ownTurnsOnly = false } = {}) {
  const combatant = combat?.combatant;
  if (!combatant) return false;
  if (user?.isGM === true) {
    return npcTurnsOnly === true && Boolean(combatant.hasPlayerOwner ?? combatant.actor?.hasPlayerOwner);
  }
  if (!ownsCombatant(combat, user)) return true;
  if (ownTurnsOnly !== true) return false;
  const actor = combatant.actor;
  const owned = actor?.testUserPermission?.(user, "OWNER") ?? combatant.isOwner ?? actor?.isOwner;
  return owned !== true;
}
