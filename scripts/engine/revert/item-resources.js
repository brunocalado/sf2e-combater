/*!
 * SF2e Combater
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */
import { MODULE_ID } from "../../constants.js";
import { t } from "../../i18n.js";
import { ammoFingerprint, ammoSnapshot, weaponSubitemSources } from "../execution/ammo.js";
import { addRevertConflictWarning, canRestoreSnapshot } from "./transaction.js";

function numeric(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function systemValue(value) {
  return value && typeof value === "object" && "value" in value ? value.value : value;
}

export async function revertCarryType(op, { warnings } = {}) {
  if (!op?.itemUuid || typeof globalThis.fromUuid !== "function") return;
  try {
    const item = await globalThis.fromUuid(op.itemUuid);
    const actor = item?.actor ?? item?.parent ?? null;
    const target = { carryType: op.carryType ?? "worn", handsHeld: op.handsHeld ?? 0 };
    const current = {
      carryType: item?.system?.equipped?.carryType ?? "worn",
      handsHeld: numeric(item?.system?.equipped?.handsHeld) ?? 0,
    };
    if (!canRestoreSnapshot({ current, expectedAfter: op.expectedAfter, warnings, label: item?.name ?? "item position" })) return;
    if (typeof actor?.changeCarryType === "function") {
      await actor.changeCarryType(item, target);
      return;
    }
    if (typeof item?.update === "function") {
      await item.update({
        "system.equipped.carryType": target.carryType,
        "system.equipped.handsHeld": target.handsHeld,
      });
    }
  } catch (_error) {
    // Best-effort: the weapon may have moved or been removed since execution.
  }
}

function systemFieldUpdatePath(item, field) {
  const current = item?.system?.[field];
  return current && typeof current === "object" && "value" in current ? `system.${field}.value` : `system.${field}`;
}

export async function revertConsumable(op, { actor, warnings }) {
  if (op?.deleted === true) {
    if (op?.expectedAfter && typeof globalThis.fromUuid !== "function") {
      canRestoreSnapshot({ current: { deleted: false }, expectedAfter: op.expectedAfter, warnings, label: "consumable" });
      return;
    }
    const currentItem = op?.itemUuid && typeof globalThis.fromUuid === "function"
      ? await globalThis.fromUuid(op.itemUuid)
      : null;
    if (!canRestoreSnapshot({ current: { deleted: !currentItem }, expectedAfter: op.expectedAfter, warnings, label: "consumable" })) return;
    if (!actor || typeof actor.createEmbeddedDocuments !== "function" || !op.sourceData) {
      throw new Error(t("Revert.CouldNotRestoreConsumable", "could not restore the consumed item"));
    }
    await actor.createEmbeddedDocuments("Item", [op.sourceData]);
    return;
  }
  if (!op?.itemUuid || typeof globalThis.fromUuid !== "function") return;
  const item = await globalThis.fromUuid(op.itemUuid);
  if (typeof item?.update !== "function") return;
  const current = {
    quantity: numeric(systemValue(item.system?.quantity)),
    uses: numeric(systemValue(item.system?.uses)),
  };
  if (!canRestoreSnapshot({ current, expectedAfter: op.expectedAfter, warnings, label: item?.name ?? "consumable" })) return;
  const update = {};
  if (op.quantityBefore !== null && op.quantityBefore !== undefined) update[systemFieldUpdatePath(item, "quantity")] = op.quantityBefore;
  if (op.usesValueBefore !== null && op.usesValueBefore !== undefined) update[systemFieldUpdatePath(item, "uses")] = op.usesValueBefore;
  if (Object.keys(update).length) await item.update(update);
}

// A value the system keeps on the actor (Vitality Network).
export async function revertResource(op, { warnings }) {
  const actor = await globalThis.fromUuid?.(op?.actorUuid);
  if (typeof actor?.updateResource !== "function") throw new Error("resource API is unavailable");
  const current = { value: actor.getResource?.(op.slug)?.value ?? null };
  if (!canRestoreSnapshot({ current, expectedAfter: op.expectedAfter, warnings, label: String(op.slug).replaceAll("-", " ") })) return;
  await actor.updateResource(op.slug, op.valueBefore);
}

export async function revertFrequency(op, { warnings } = {}) {
  if (!op?.itemUuid || typeof globalThis.fromUuid !== "function") return;
  const item = await globalThis.fromUuid(op.itemUuid);
  if (typeof item?.update !== "function" || op.valueBefore === null || op.valueBefore === undefined) return;
  const current = { value: numeric(systemValue(item?.system?.frequency?.value)) };
  if (!canRestoreSnapshot({ current, expectedAfter: op.expectedAfter, warnings, label: item?.name ?? "frequency" })) return;
  await item.update({ "system.frequency.value": op.valueBefore });
}

export async function revertReload(op, { warnings } = {}) {
  if (!op?.weaponUuid || typeof globalThis.fromUuid !== "function") return;
  const weapon = await globalThis.fromUuid(op.weaponUuid);
  const subitems = weapon?.subitems;
  const subitem = typeof subitems?.get === "function"
    ? subitems.get(op.subitemId)
    : (typeof subitems?.find === "function" ? subitems.find((item) => item.id === op.subitemId) : null);
  if (!subitem || typeof subitem.detach !== "function") return;
  const current = { quantity: numeric(subitem.quantity ?? subitem.system?.quantity) };
  if (!canRestoreSnapshot({ current, expectedAfter: op.expectedAfter, warnings, label: weapon?.name ?? "reload" })) return;
  await subitem.detach({ skipConfirm: true, quantity: op.addedQuantity });
}

// Puts back the stacks a shot spent from. The system deletes an emptied tank and lowers a magazine or
// loose rounds, so the stacks return as they were before the shot, and only while nothing else has
// changed them. The GM and the player share the step and may both press undo: each write checks what
// is there first.
export async function revertAmmo(op, { warnings = [] } = {}) {
  const weapon = await globalThis.fromUuid?.(op?.weaponUuid);
  const snapshot = ammoSnapshot(weapon);
  if (!snapshot || weapon.isOwner !== true) {
    addRevertConflictWarning(warnings, weapon?.name ?? "ammunition");
    return;
  }
  const looseIds = [...op.looseBefore.map((source) => source._id), ...op.looseCreated];
  if (!canRestoreSnapshot({ current: { state: ammoFingerprint(snapshot, looseIds) }, expectedAfter: op.expectedAfter })) {
    warnings.push(t(op.rounds === 1 ? "Revert.AmmoChangedOne" : "Revert.AmmoChangedMany", op.rounds === 1
      ? "{weapon}: the ammunition changed after this shot, so 1 round was not returned. Add it on the sheet."
      : "{weapon}: the ammunition changed after this shot, so {rounds} rounds were not returned. Add them on the sheet.", { weapon: weapon.name, rounds: op.rounds }));
    return;
  }

  const actor = weapon.actor;
  const has = (id) => Boolean(actor.items.get(id));
  const attempt = async (write) => {
    try {
      await write();
    } catch (error) {
      console.error(`${MODULE_ID} | Could not return the ammunition of ${weapon.name}:`, error);
      warnings.push(t("Revert.CouldNotRevert", "Could not revert {kind}: {error}", { kind: weapon.name, error: error?.message ?? error }));
    }
  };
  await attempt(() => weapon.update({ "system.subitems": [...weaponSubitemSources(weapon).others, ...op.loadedBefore] }));
  const created = op.looseCreated.filter(has);
  if (created.length) await attempt(() => actor.deleteEmbeddedDocuments("Item", created));
  const changed = op.looseBefore.filter((source) => has(source._id));
  if (changed.length) {
    await attempt(() => actor.updateEmbeddedDocuments("Item", changed.map(({ _id, system }) => ({
      _id, "system.quantity": system.quantity, "system.uses.value": system.uses.value,
    }))));
  }
  // Same id, so a weapon that draws from this stack (selectedAmmoId) still finds it.
  const missing = op.looseBefore.filter((source) => !has(source._id));
  if (missing.length) await attempt(() => actor.createEmbeddedDocuments("Item", missing, { keepId: true }));
}
