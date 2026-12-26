/*!
 * SF2e Combater
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */
// A creature's reactions, read once per actor and kept until an item changes.

import { collectionValues } from "../foundry-data.js";
import { readActionCost } from "../readers/item-action-reader.js";
import { readTrigger, slugify } from "../readers/action/reader.js";

// Keyed by the Actor instance, not its uuid: core builds a new synthetic actor under the same uuid when
// a token's delta is restored or its actor or link changes, with no item hook, and the old entry would
// answer for it. A deleted actor's entry goes with it.
let cache = new WeakMap();
const REACTION_ITEM_TYPES = new Set(["action", "feat"]);

function isReaction(item) {
  if (!REACTION_ITEM_TYPES.has(item?.type)) return false;
  const cost = readActionCost(item);
  return cost?.type === "reaction" || cost?.actionCost === "reaction";
}

function readReactions(actor) {
  return collectionValues(actor?.items).filter(isReaction).map((item) => ({
    id: item.id,
    // PF2e leaves most compendium slugs empty and derives them from the name.
    slug: slugify(item.slug ?? item.system?.slug ?? item.name ?? ""),
    name: item.name ?? "",
    item,
    trigger: readTrigger(item),
    traits: Array.isArray(item.system?.traits?.value) ? item.system.traits.value.map(String) : [],
  }));
}

export function actorReactions(actor) {
  if (!actor) return [];
  if (!cache.has(actor)) cache.set(actor, readReactions(actor));
  return cache.get(actor);
}

export function clearReactionCache() {
  cache = new WeakMap();
}
