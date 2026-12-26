/*!
 * SF2e Combater
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */
import { DELAY_FLAG, MODULE_ID } from "../constants.js";
import { collectionValues } from "../foundry-data.js";
import { t } from "../i18n.js";
import { isMinion } from "./summoned-creatures.js";

// Conditions that stop a creature from using reactions (PF2e: "can't act", or confused's
// "can't ... use reactions"). Dying always brings unconscious, but a token can carry it alone.
const BLOCKING_CONDITIONS = ["confused", "dying", "paralyzed", "petrified", "stunned", "unconscious"];

// PF2e ships no effect items for most of these spells, so a GM-made effect is matched by its
// slug or name: "Spell Effect: Laughing Fit", "Effect: Hideous Laughter (Failure)", and so on.
const BLOCKING_EFFECTS = [
  "laughing-fit", "hideous-laughter", "infectious-comedy", "roaring-applause",
  "uncontrollable-dance", "irresistible-dance", "overwhelming-memory", "wave-of-despair",
  "spirit-song", "phantasmagoria", "faerie-dust", "airburst",
];

const slugify = (value) => String(value ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const itemSlug = (item) => slugify(item?.slug ?? item?.system?.slug);
const expired = (item) => item?.isExpired === true || item?.system?.expired === true;

// With "Reactions before first turn" off, a creature has no reaction until its first turn of the
// encounter starts: round 1, before the order reaches it. The system's roundOfLastTurn flag is not
// used, since it survives resetting or re-running an encounter. A creature that started its turn
// and Delayed (it now sits later in the order) has had its turn.
export function awaitingFirstTurn(combatant, combat = globalThis.game?.combat, { reactionsBeforeFirstTurn = true } = {}) {
  if (reactionsBeforeFirstTurn !== false || !combat?.started || !combatant) return false;
  if ((Number(combat.round) || 0) > 1) return false;
  if (combatant.flags?.[MODULE_ID]?.[DELAY_FLAG]) return false;
  const index = Array.from(combat.turns ?? []).findIndex((entry) => entry?.id === combatant.id);
  return index < 0 || index > Number(combat.turn);
}

// A creature that Delayed can't use reactions until its turn resumes. Its reaction isn't spent, so
// Delay is checked here instead of marking the reaction used: it is there again when the creature
// rejoins. It is apart from reactionBlock because the matcher's fell/gained exceptions apply to
// conditions only, and the UI words each reason differently. The flag is cleared just after
// that turn starts, so the creature whose turn it is never counts. Read raw: state/turn-controls.js
// imports this file.
export function delayingTurn(combatant, combat = combatant?.parent ?? globalThis.game?.combat) {
  return Boolean(combatant?.flags?.[MODULE_ID]?.[DELAY_FLAG]) && combat?.combatant?.id !== combatant.id;
}

// What keeps this actor from reacting ({ slug, name }), or null when it can react.
export function reactionBlock(actor) {
  // Before any condition: the matcher lets a creature that just fell react, and a minion never can.
  if (isMinion(actor)) return { slug: "minion", name: t("ActionTracker.Minion", "Minion") };
  const condition = collectionValues(actor?.itemTypes?.condition).find((item) => !expired(item)
    && item.active !== false && BLOCKING_CONDITIONS.includes(itemSlug(item)));
  if (condition) return { slug: itemSlug(condition), name: condition.name ?? itemSlug(condition) };
  const effect = collectionValues(actor?.itemTypes?.effect).find((item) => {
    if (expired(item)) return false;
    const keys = [itemSlug(item), slugify(item.name)];
    return BLOCKING_EFFECTS.some((slug) => keys.some((key) => key.includes(slug)));
  });
  return effect ? { slug: itemSlug(effect) || slugify(effect.name), name: effect.name } : null;
}
