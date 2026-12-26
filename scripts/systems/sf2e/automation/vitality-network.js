/*!
 * SF2e Combater
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */
// Based on sf2e-anachronism-automation by TactiCool-HUN (MIT).
// Mystic vitality network: it recharges at the start of the owner's turn, and Transfer Vitality
// spends it to heal. The network is the resource the SpecialResource rule creates on the actor:
// SF2e stores it under the camelCased slug, actor.system.resources.vitalityNetwork.
import { MODULE_ID, TOOLKIT_ID } from "../../../constants.js";
import { t } from "../../../i18n.js";
import { SETTINGS, setting } from "../../../settings.js";
import { setTarget } from "../../../engine/execution/targets.js";
import { anachronismActive, SKIPPED_FEATURES } from "./coexistence.js";
import { isPassiveWriter } from "./writer.js";

export const VITALITY_SLUG = "vitality-network";
const RESOURCE_KEY = "vitalityNetwork";
const FEATURE_KEY = "Sf2e.Feature.VitalityRecharge";

// Spell DC proficiency rank: 1 trained .. 4 legendary.
export function rechargeAmount(spellDcRank) {
  const rank = Number(spellDcRank) || 0;
  if (rank <= 2) return 4;
  return rank === 3 ? 6 : 8;
}

// The most one Transfer Vitality heals: by level, for a mystic and for the multiclass dedication.
export function transferCap(level, isMystic) {
  const tiers = isMystic ? [10, 20, 30, 40, 50] : [10, 15, 20, 25, 30];
  const value = Number(level) || 0;
  return tiers[value < 5 ? 0 : value < 10 ? 1 : value < 15 ? 2 : value < 20 ? 3 : 4];
}

export function vitalityNetwork(actor) {
  const resource = actor?.system?.resources?.[RESOURCE_KEY];
  if (!resource) return null;
  return { slug: VITALITY_SLUG, value: Number(resource.value) || 0, max: Number(resource.max) || 0 };
}

// The best spell DC statistic's rank, else the spellcasting proficiency: the system leaves spellDC
// null for an actor with no spellcasting entry.
export function spellDcRank(actor) {
  const rank = actor?.system?.attributes?.spellDC?.rank ?? actor?.system?.proficiencies?.spellcasting?.rank;
  return Number(rank) || 0;
}

export function actorTransferCap(actor) {
  const level = actor?.system?.details?.level?.value ?? actor?.level ?? 1;
  return transferCap(level, actor?.class?.slug === "mystic");
}

async function askAmount(max) {
  const field = new foundry.data.fields.NumberField({
    min: 1,
    max,
    integer: true,
    label: t("Sf2e.Vitality.Healing", "Healing"),
    hint: t("Sf2e.Vitality.Possible", "Possible heal: 1 - {max}", { max }),
  });
  const response = await foundry.applications.api.DialogV2.input({
    classes: [MODULE_ID, TOOLKIT_ID, "sf-window", "themed", "theme-dark"],
    window: { title: t("Sf2e.Vitality.Title", "Vitality Network Healing"), icon: "fa-solid fa-notes-medical" },
    content: field.toFormGroup({}, { name: "healing", value: max }).outerHTML,
    ok: { label: t("Sf2e.Vitality.Confirm", "Transfer Vitality"), icon: "fa-solid fa-notes-medical", class: "sf-btn is-primary" },
    rejectClose: false,
  });
  const amount = Number(response?.healing);
  return Number.isInteger(amount) && amount >= 1 ? Math.min(amount, max) : null;
}

// Actors with a transfer running on this client: a second click or macro would spend the same points
// again, because the dialog and the roll both come before the network is written. There is no lock
// across clients (such as a GM query): the caller writes its own resource, and two owners of one actor
// racing each other is accepted.
const inFlight = new Set();

// `{ busy: true }` when a transfer of this actor is already running, `{ cancelled: true }` when the
// dialog was closed; null when nothing could be healed.
export async function transferVitality({ actor, target = null, amount = null } = {}) {
  if (inFlight.has(actor?.uuid)) return { busy: true };
  inFlight.add(actor?.uuid);
  try {
    const available = () => Math.min(vitalityNetwork(actor)?.value ?? 0, actorTransferCap(actor));
    const warnEmpty = () => globalThis.ui?.notifications?.warn?.(t("Avail.NetworkEmpty", "Your vitality network is empty."));
    if (available() <= 0) {
      warnEmpty();
      return null;
    }
    const asked = amount ?? await askAmount(available());
    if (!asked) return { cancelled: true };

    const DamageRoll = globalThis.CONFIG?.Dice?.rolls?.find((roll) => roll.name === "DamageRoll");
    if (!DamageRoll) {
      console.warn(`${MODULE_ID} | Transfer Vitality: DamageRoll is not available.`);
      return null;
    }
    // Read again: the network may have changed while the dialog was open.
    const healed = Math.min(asked, available());
    if (healed <= 0) {
      warnEmpty();
      return null;
    }
    const network = vitalityNetwork(actor);
    const roll = await new DamageRoll(`${healed}[healing]`).evaluate();
    await actor.updateResource(network.slug, network.value - healed);
    if (target) setTarget(target);
    const message = await roll.toMessage({ speaker: globalThis.ChatMessage?.getSpeaker?.({ actor }) ?? { actor: actor.id } });
    return { healed, messageId: message?.id ?? null, slug: network.slug, valueBefore: network.value, valueAfter: vitalityNetwork(actor)?.value ?? null };
  } catch (err) {
    console.error(`${MODULE_ID} | Transfer Vitality failed`, err);
    return null;
  } finally {
    inFlight.delete(actor?.uuid);
  }
}

export function registerVitalityRecharge() {
  if (anachronismActive()) {
    SKIPPED_FEATURES.push(FEATURE_KEY);
    return;
  }
  Hooks.on("pf2e.startTurn", async (combatant) => {
    try {
      if (!setting(SETTINGS.sf2eVitalityRecharge)) return;
      const actor = combatant?.actor;
      const network = vitalityNetwork(actor);
      if (!network || !isPassiveWriter(actor)) return;
      await actor.updateResource(network.slug, Math.min(network.value + rechargeAmount(spellDcRank(actor)), network.max));
    } catch (err) {
      console.error(`${MODULE_ID} | Vitality network recharge failed`, err);
    }
  });
}
