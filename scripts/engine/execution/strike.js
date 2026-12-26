/*!
 * SF2e Combater
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */
import { t } from "../../i18n.js";
import { ammoRevertOp, ammoSnapshot } from "./ammo.js";
import { chatActionRevert } from "./chat-revert.js";
import { attachRevertOp, executionPatch } from "./results.js";
import { resolveTarget, setTarget } from "./targets.js";
import { setNpcWeaponLoaded } from "../npc-reload-state.js";

function numeric(value, fallback = null) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

export function strikeVariantIndex(step, action, choices = {}) {
  if (Number.isFinite(choices?.variantIndex)) return Math.max(0, Math.min(2, choices.variantIndex));
  if (Number.isFinite(step?.mapOverride)) return Math.max(0, Math.min(2, step.mapOverride));
  const attackIndex = numeric(step?.attackIndex ?? action?.attackIndex, null);
  return Number.isFinite(attackIndex) && attackIndex > 1 ? Math.min(2, attackIndex - 1) : 0;
}

function strikeVariant(action, index) {
  const variants = Array.isArray(action?.variants) ? action.variants : [];
  return variants[index] ?? null;
}

export async function executeStrike({ actor, step, action, event, choices = {} }) {
  const target = resolveTarget(step, action, choices);
  if (!target) return { status: "needs-choice", choices: ["target"], patch: {} };
  setTarget(target.token);

  // A Strike that changes shape mid-plan (SF2e solar flare after Attune) is read fresh from the sheet.
  const fresh = action?.refreshStrikeSlug
    ? (actor?.system?.actions ?? []).find((entry) => entry?.type === "strike" && entry?.slug === action.refreshStrikeSlug && entry?.ready !== false)
    : null;
  if (action?.refreshStrikeSlug && !fresh) {
    const error = t("Exec.StrikeNotAvailableYet", "{name} isn't available on the sheet yet.", { name: action.name ?? "" });
    return { status: "failed", patch: executionPatch({ targetTokenIds: [target.id], targetLabel: target.label }, "failed", { error }), error };
  }
  const variant = strikeVariant(fresh ? { variants: fresh.variants } : action, strikeVariantIndex(step, action, choices));
  const roller = variant?.roll ?? action?.strike?.roll ?? action?.attack ?? action?.roll;
  if (typeof roller !== "function") {
    return {
      status: "failed",
      patch: executionPatch({ targetTokenIds: [target.id], targetLabel: target.label }, "failed", { error: t("Exec.NoStrikeApi", "Strike roll API is not available.") }),
      error: t("Exec.NoStrikeApi", "Strike roll API is not available."),
    };
  }
  // Read by id each time: an alternate usage (thrown, melee) holds a clone of the weapon.
  const weaponId = action?.item?.id ?? action?.strike?.item?.id;
  const ammoBefore = ammoSnapshot(actor?.items?.get?.(weaponId));
  // PF2e reads strike targets from game.user.targets after setTarget, matching sheet strike clicks.
  const result = await roller.call(variant ?? action?.strike ?? action, { event });
  // The system returns null only when nothing was rolled: the roll dialog was closed, or it warned about
  // ammo or range. Every completed roll returns the roll. Only null counts, so a wrapper that returns
  // nothing never leaves a rolled Strike free to run again.
  if (result === null) return { status: "cancelled", patch: {} };
  // The ammunition goes inside the envelope: attachRevertOp would drop the markers adoptStepChat needs.
  const revert = chatActionRevert(result, action, { target });
  const ammoOp = ammoRevertOp(ammoBefore, ammoSnapshot(actor?.items?.get?.(weaponId)));
  if (ammoOp) revert.ops.push(ammoOp);
  const execution = {
    status: "done",
    patch: executionPatch({ targetTokenIds: [target.id], targetLabel: target.label }, "done", {
      result: t("Exec.StrikeOpened", "Strike roll opened."),
      revert,
    }),
    nativeResult: result,
  };
  const reloadStateOp = await setNpcWeaponLoaded(actor, action, false);
  return attachRevertOp(execution, reloadStateOp);
}
