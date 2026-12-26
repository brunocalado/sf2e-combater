/*!
 * SF2e Combater
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */
import { SETTINGS, settingOrDefault } from "../../settings.js";
import { expendAmmoActive } from "../../systems/sf2e/automation/coexistence.js";

const isStack = (weapon, item) => item.isOfType("ammo") || (item.isOfType("weapon") && item.isAmmoFor(weapon));

// What the sheet shows as rounds: a magazine's uses, or how many loose rounds there are.
// Takes a document or its source.
export function roundsIn(stack) {
  const uses = stack.system.uses;
  return uses?.max > 1 ? uses.value : stack.system.quantity;
}

export function loadedStacks(weapon) {
  return [...(weapon?.subitems ?? [])].filter((item) => isStack(weapon, item)).toSorted((a, b) => a.sort - b.sort);
}

export function totalRounds(weapon) {
  return loadedStacks(weapon).reduce((total, stack) => total + roundsIn(stack), 0);
}

// The system spends nothing for Area Fire and Auto-Fire, so Combater does, for characters only: NPC attacks
// track no ammunition. A grenade has no `ammo`: it is used up itself.
export function spendsAreaAmmo(weapon) {
  return weapon?.actor?.type === "character"
    && Boolean(weapon.system.ammo) && !weapon.system.ammo.builtIn
    && settingOrDefault(SETTINGS.sf2eAmmoSpending, true) === true
    && !expendAmmoActive();
}

// `rounds` leaves the Primary Target Strike out: the system spends that one, or, with an area weapon, nobody does.
export function areaFireCost({ type, expend, strikeExpend = 0, loaded, creatures, hasPrimary, perCreature = 2 }) {
  if (type !== "auto-fire") return { rounds: expend, covered: creatures, primary: false };
  // Primary Target is optional: it must not leave Auto-Fire without rounds for one creature.
  const primary = hasPrimary && loaded - strikeExpend >= perCreature;
  const left = loaded - (primary ? strikeExpend : 0);
  const covered = Math.min(creatures, Math.floor(left / perCreature));
  return { rounds: covered * perCreature, covered, primary };
}

// consume() lowers one stack and may delete it, so read the weapon again for every stack.
// Resolves with the rounds that really left the weapon.
export async function spendRounds(actor, weaponId, rounds) {
  let spent = 0;
  while (spent < rounds) {
    const weapon = actor.items.get(weaponId);
    const stack = loadedStacks(weapon).find((item) => item.isOfType("ammo") && roundsIn(item) > 0);
    if (!stack) break;
    const before = totalRounds(weapon);
    await stack.consume(Math.min(rounds - spent, roundsIn(stack)));
    const lowered = before - totalRounds(actor.items.get(weaponId));
    if (lowered <= 0) break; // another module vetoed the update
    spent += lowered;
  }
  return spent;
}

// The weapon's stored subitems, split into its ammunition and the rest (upgrades). Read from the
// weapon and not with each stack's toObject(): the system gives a loaded stack the weapon's own
// carry type, and writing that back would change the stack.
export function weaponSubitemSources(weapon) {
  const ids = new Set(loadedStacks(weapon).map((item) => item.id));
  const sources = weapon.toObject().system.subitems ?? [];
  return { loaded: sources.filter((source) => ids.has(source._id)), others: sources.filter((source) => !ids.has(source._id)) };
}

// Sources, not documents: the op is stored on the synced draft.
export function ammoSnapshot(weapon) {
  if (!weapon?.actor || !weapon.system.ammo || weapon.system.ammo.builtIn) return null;
  return {
    weaponUuid: weapon.uuid,
    loaded: weaponSubitemSources(weapon).loaded,
    loose: weapon.actor.itemTypes.ammo.map((item) => item.toObject()),
  };
}

const stamp = ({ _id, system }) => `${_id}:${system.quantity}:${system.uses?.value ?? "-"}`;
const stamps = (sources) => sources.map(stamp).toSorted().join(",");

// One string, because canRestoreSnapshot compares with Object.is. Of the inventory only the stacks the
// op names count: spending arrows must not block the undo of a rifle shot.
export function ammoFingerprint(snapshot, looseIds) {
  return `${stamps(snapshot.loaded)}|${stamps(snapshot.loose.filter((source) => looseIds.includes(source._id)))}`;
}

// Null when nothing changed, or when either snapshot is null (NPC attacks, melee weapons).
export function ammoRevertOp(before, after) {
  if (!before || !after) return null;
  const was = new Map(before.loose.map((source) => [source._id, stamp(source)]));
  const now = new Map(after.loose.map((source) => [source._id, stamp(source)]));
  const looseBefore = before.loose.filter((source) => now.get(source._id) !== stamp(source));
  const looseCreated = [...now.keys()].filter((id) => !was.has(id));
  const looseIds = [...looseBefore.map((source) => source._id), ...looseCreated];
  if (!looseIds.length && stamps(before.loaded) === stamps(after.loaded)) return null;
  const rounds = (snapshot) => [...snapshot.loaded, ...snapshot.loose.filter((source) => looseIds.includes(source._id))]
    .reduce((total, source) => total + roundsIn(source), 0);
  return {
    kind: "ammo",
    weaponUuid: before.weaponUuid,
    loadedBefore: before.loaded,
    looseBefore,
    looseCreated,
    expectedAfter: { state: ammoFingerprint(after, looseIds) },
    rounds: rounds(before) - rounds(after),
  };
}
