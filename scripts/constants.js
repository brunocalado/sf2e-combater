/*!
 * SF2e Combater
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */
export const MODULE_ID = "sf2e-combater";

// The required module that holds the shared look: its class on a root brings the tokens and fonts, and it has the
// chat card template.
export const TOOLKIT_ID = "sf2e-toolkit";

// Its creatures live as long as an effect on the summoner, which only it renews and ends.
export const SUMMONS_ID = "sf2e-summons";

// Its starships stand on the map only as markers, and its cards say what a station action cost.
export const SBATTLE_ID = "sf2e-sbattle";

// The module this one was forked from. Both active in one world count actions and forward turns twice,
// so main.js warns the GM about it. Nothing it stored is read or migrated: a new id is a new scope, and
// a migration would be kept forever for the few worlds that switch once.
export const UPSTREAM_MODULE_ID = "pf2e-combater";

// Combatant flag held while a creature waits after Delay.
export const DELAY_FLAG = "delayedTurn";

// Chat message flag on an Area Fire or Auto-Fire card whose ammunition is already accounted for.
export const AMMO_FLAG = "ammo";

// Chat message flag: the uuids of the creatures in the action's area that the player who ran it couldn't see.
export const UNSEEN_FLAG = "unseen";

export const STORAGE_KEYS = {
  panelState: `${MODULE_ID}.panelState`,
  browserState: `${MODULE_ID}.browserState`,
  actionFavorites: `${MODULE_ID}.actionFavorites`,
  preferenceProfiles: `${MODULE_ID}.preferenceProfiles`,
  draftPlans: `${MODULE_ID}.draftPlans`,
  sharedDraftPlans: `${MODULE_ID}.sharedDraftPlans`,
};

export const ACTION_COST = {
  free: 0,
  one: 1,
  two: 2,
  three: 3,
  reaction: "reaction",
};

export const CONFIDENCE = {
  high: "high",
  medium: "medium",
  low: "low",
};
