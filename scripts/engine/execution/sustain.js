/*!
 * SF2e Combater
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */
import { MODULE_ID, SUMMONS_ID } from "../../constants.js";
import { collectionValues } from "../../foundry-data.js";
import { t } from "../../i18n.js";
import { slugify } from "../action/text.js";
import { canRestoreSnapshot } from "../revert/transaction.js";
import { chatMessageIdFromResult } from "./chat-revert.js";
import { createGuidance } from "./guidance.js";
import { executionPatch, revertEnvelope } from "./results.js";

export async function resolveSustainedSpell(actor, sustained) {
  const uuid = sustained?.spellUuid;
  if (uuid && typeof globalThis.fromUuid === "function") {
    try {
      const document = await globalThis.fromUuid(uuid);
      if (document) return document;
    } catch (_error) {
      // Fall through to a slug match on the actor.
    }
  }
  const target = slugify(sustained?.id ?? sustained?.spellSlug ?? sustained?.name);
  if (!target) return null;
  return collectionValues(actor?.itemTypes?.spell).find(
    (spell) => slugify(spell?.slug ?? spell?.system?.slug ?? spell?.name) === target,
  ) ?? null;
}

// Re-posts the spell card flagged as a sustain (flags.sf2e-combater.sustain), so other modules can tell it
// from a new cast: an animation module keeps the spell's lasting animation instead of replaying it.
async function postSustainCard(spell, sustained) {
  const flag = { name: spell.name ?? sustained?.name ?? null, spellUuid: spell.uuid ?? sustained?.spellUuid ?? null };
  const draft = await spell.toMessage(undefined, {
    create: false,
    rollMode: globalThis.game?.settings?.get?.("core", "rollMode"),
  });
  // A spell that ignored create: false already posted its card.
  if (typeof draft?.updateSource !== "function" || draft.id) return draft;
  draft.updateSource({ flags: { [MODULE_ID]: { sustain: flag } } });
  return draft.constructor.create(draft.toObject(), { renderSheet: false });
}

export const summonState = (effect) => ({
  start: { ...effect.system.start },
  expiry: effect.system.duration.expiry,
  turn: effect.flags[SUMMONS_ID].turn ?? null,
  sustained: effect.flags[SUMMONS_ID].sustained ?? 0,
});

// What a step holds once its summon was sustained, with how to undo it.
export const summonSustainPatch = (effect, before) => executionPatch({}, "done", {
  result: t("Exec.SummonSustained", "Sustained {name}.", { name: effect.name }),
  revert: revertEnvelope([{ kind: "summon-sustain", effectUuid: effect.uuid, before, expectedAfter: { sustained: before.sustained + 1 } }]),
});

// Re-posting the card of a summon would not renew the creature, and would offer to summon another.
async function sustainSummon(sustained) {
  const failed = (error) => ({ status: "failed", patch: executionPatch({}, "failed", { error }), error });
  const effect = await globalThis.fromUuid(sustained.summonEffect);
  const api = globalThis.game.modules.get(SUMMONS_ID)?.api;
  if (!effect || !api) return failed(t("Exec.SummonGone", "{name} has already ended.", { name: sustained.name }));
  const before = summonState(effect);
  try {
    if (!await api.sustain(effect.uuid)) return failed(t("Exec.SummonAtMaximum", "{name} cannot be sustained any longer.", { name: effect.name }));
  } catch (error) {
    // What Summons refuses is a key of its own lang file.
    return failed(globalThis.game.i18n.localize(error.message));
  }
  return { status: "done", patch: summonSustainPatch(effect, before) };
}

export async function revertSummonSustain(op, { warnings } = {}) {
  const effect = await globalThis.fromUuid(op.effectUuid);
  if (!effect) return;
  const current = { sustained: effect.flags?.[SUMMONS_ID]?.sustained ?? 0 };
  if (!canRestoreSnapshot({ current, expectedAfter: op.expectedAfter, warnings, label: effect.name })) return;
  const { start, expiry, turn, sustained } = op.before;
  await effect.update({
    "system.start": start,
    "system.duration.expiry": expiry,
    [`flags.${SUMMONS_ID}.turn`]: turn,
    [`flags.${SUMMONS_ID}.sustained`]: sustained,
  });
}

export async function executeSustainSpell({ actor, step, action }) {
  const sustained = step?.sustainedSpell ?? {};
  if (sustained.summonEffect) return sustainSummon(sustained);
  const spell = await resolveSustainedSpell(actor, sustained);
  let messageId = null;
  if (typeof spell?.toMessage === "function") {
    const message = await postSustainCard(spell, sustained);
    messageId = chatMessageIdFromResult({ message }) ?? message?.id ?? message?._id ?? null;
  } else {
    await createGuidance({ ...action, reason: sustained?.name ? t("Exec.SustainReason", "Sustain {name}.", { name: sustained.name }) : action?.reason }, actor);
  }
  return {
    status: "done",
    patch: executionPatch({}, "done", {
      result: spell ? t("Exec.RePosted", "Re-posted {name}.", { name: spell.name ?? sustained?.name ?? t("Exec.Spell", "spell") }) : t("Exec.PostedSustainReminder", "Posted sustain reminder."),
      revert: revertEnvelope(messageId ? [{ kind: "chat", messageId }] : []),
    }),
  };
}
