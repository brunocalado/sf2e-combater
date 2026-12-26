/*!
 * SF2e Combater
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */
// Using or skipping a reaction from its prompt card.
//
// The click runs on the owner's client: the reaction is rolled or posted the way the panel does it,
// spent through the turn-control path, and then the GM is asked to record the row's state on the
// card (players cannot edit the GM's message).

import { MODULE_ID } from "../constants.js";
import { executeOpenItem } from "../engine/execution/native-item.js";
import { t } from "../i18n.js";
import { actorStrikeOptions } from "../readers/action/reader.js";
import { requestReactionPromptResolve } from "../queries.js";
import { delayingTurn } from "../rules/reaction-block.js";
import { ownsTurn, reactionUsed, sendTurnControlRequest, turnIdentity } from "../state/turn-controls.js";
import { amendUpdate, degreeLabel } from "./amend.js";
import { ROW_STATE, liveRowState, promptFlag, refreshVisibleReactionCards } from "./card.js";
import { SYSTEM_ID } from "../system.js";

// Rows being used right now on this client, so a double-click rolls once.
const busy = new Set();

/** The card's rows with one row resolved. Only a pending row changes: the first click wins. */
export function resolvedRows(flag, { combatantId, state, usedName = "" } = {}) {
  return (flag?.rows ?? []).map((row) => {
    if (row.combatantId !== combatantId || (row.state ?? ROW_STATE.PENDING) !== ROW_STATE.PENDING) return row;
    if (state !== ROW_STATE.USED && state !== ROW_STATE.SKIPPED) return row;
    return { ...row, state, ...(state === ROW_STATE.USED ? { usedName } : {}) };
  });
}

function isActiveGM() {
  const user = globalThis.game?.user;
  const activeGM = globalThis.game?.users?.activeGM;
  return Boolean(user?.isGM && (!activeGM || activeGM.id === user.id));
}

/**
 * GM side: record a row as used or skipped. `user` is the sender the server names; the request's
 * own fields are never trusted for who is asking.
 */
export async function handleReactionPromptResolve(payload = {}, { user } = {}) {
  if (!isActiveGM()) return false;
  const message = globalThis.game?.messages?.get?.(payload.messageId);
  const flag = promptFlag(message);
  if (!flag || !user) return false;
  const combat = globalThis.game?.combats?.get?.(flag.combatId);
  const combatant = combat?.combatants?.get?.(payload.combatantId);
  // A creature that already left the fight can still be skipped by the GM, nobody else.
  if (!(combatant ? ownsTurn(combatant, user) : user.isGM)) return false;
  const rows = resolvedRows(flag, payload);
  if (rows.every((row, index) => row === flag.rows[index])) return false;
  await message.update({ [`flags.${MODULE_ID}.reactionPrompt.rows`]: rows });
  if (payload.state === ROW_STATE.USED) {
    try {
      await amendTriggeringRoll(flag, payload);
    } catch (error) {
      console.warn(`${MODULE_ID} | reaction amend`, error);
    }
  }
  return true;
}

// GM side: the reaction that was used adds its bonus to the roll that triggered it (see amend.js).
async function amendTriggeringRoll(flag, payload) {
  const row = flag.rows?.find((entry) => entry.combatantId === payload.combatantId);
  const option = row?.options?.find((entry) => entry.reactionId === payload.reactionId) ?? null;
  const trigger = option?.amend ? globalThis.game?.messages?.get?.(flag.eventId) : null;
  if (!trigger) return false;
  const result = amendUpdate(trigger, option.amend, {
    key: `${flag.eventId}:${payload.combatantId}:${payload.reactionId}`,
    label: option.name,
    degreeLabel: degreeLabel(["attack-roll", "spell-attack-roll"].includes(trigger.flags?.[SYSTEM_ID]?.context?.type)),
  });
  if (!result) return false;
  await trigger.update(result.update);
  return true;
}

async function resolveRow(message, combatantId, state, usedName = "", reactionId = null) {
  const payload = { messageId: message.id, combatantId, state, usedName, reactionId };
  if (isActiveGM()) return handleReactionPromptResolve(payload, { user: globalThis.game.user });
  return requestReactionPromptResolve(payload);
}

function rowOf(message, combatantId) {
  const flag = promptFlag(message);
  const row = flag?.rows?.find((entry) => entry.combatantId === combatantId) ?? null;
  const combat = globalThis.game?.combats?.get?.(flag?.combatId) ?? null;
  return { flag, row, combat, combatant: combat?.combatants?.get?.(combatantId) ?? null };
}

// Strike rolls read the user's targets: point at the creature, roll, then put the targets back.
async function withTarget(tokenId, run) {
  const layer = globalThis.canvas?.tokens;
  const target = tokenId ? layer?.get?.(tokenId) ?? null : null;
  const previous = [...(globalThis.game?.user?.targets ?? [])].map((token) => token.id);
  if (target?.setTarget) target.setTarget(true, { releaseOthers: true });
  try {
    return await run();
  } finally {
    if (target) {
      if (typeof layer?.setTargets === "function") layer.setTargets(previous);
      else {
        target.setTarget?.(false, { releaseOthers: true });
        for (const id of previous) layer?.get?.(id)?.setTarget?.(true, { releaseOthers: false });
      }
    }
  }
}

async function rollReactionStrike({ actor, option, strikeId, event }) {
  const wanted = strikeId ?? option.strikes[0]?.id;
  const strike = actorStrikeOptions(actor).find((entry) => entry.id === wanted);
  const variant = strike?.variants?.[0];
  if (typeof variant?.roll !== "function") {
    throw Error(t("Reactions.StrikeMissing", "That Strike is no longer available."));
  }
  // A reaction's Strike takes no multiple attack penalty: the first variant.
  const roll = await withTarget(option.strikeTargetTokenId, () => variant.roll({ event }));
  return roll !== null && roll !== undefined;
}

async function spendReaction(combat, combatant) {
  if (reactionUsed(combatant)) return true;
  return sendTurnControlRequest({
    ...turnIdentity(combat), action: "reaction", reactionId: combatant.id, used: true,
  });
}

// executeOpenItem falls back to opening the sheet or a guidance note when the reaction could not
// be posted: nothing was used.
function reactionPosted(result) {
  return Boolean(result) && !result.openedSheet && !result.opened && !result.guidance && !result.castFailed;
}

export async function useReactionFromCard({ message, combatantId, reactionId, strikeId = null, event = null } = {}) {
  const { flag, row, combat, combatant } = rowOf(message, combatantId);
  const option = row?.options?.find((entry) => entry.reactionId === reactionId) ?? null;
  const key = `${message?.id}:${combatantId}`;
  if (!flag || !option || !combatant || busy.has(key)) return false;
  if (!ownsTurn(combatant)) throw Error(t("Reactions.NotYours", "You can only use your own creature's reaction."));
  if (delayingTurn(combatant, combat)) {
    throw Error(t("Reactions.ListDelaying", "{name} is delaying and cannot use reactions.", { name: combatant.name ?? "" }));
  }
  if (liveRowState(flag, row) !== ROW_STATE.PENDING) {
    refreshVisibleReactionCards();
    return false;
  }
  const actor = combatant.actor;
  busy.add(key);
  try {
    let done;
    const strike = Boolean(option.strikes?.length);
    if (strike) {
      done = await rollReactionStrike({ actor, option, strikeId, event });
    } else {
      const item = actor?.items?.get?.(option.reactionId) ?? null;
      if (!item) throw Error(t("Reactions.ReactionMissing", "{name} is no longer on this creature.", { name: option.name }));
      done = reactionPosted(await executeOpenItem({ actor, event, action: { item, name: option.name, slug: option.slug, actionCost: "reaction", actionType: "reaction", executable: "open-item" } }));
    }
    // A cancelled roll dialog spends nothing and leaves the row waiting.
    if (!done) return false;
    // Before the fight begins (a reaction to rolling initiative) there is no turn to spend it in,
    // and every creature regains its reaction when its first turn starts.
    if (combat?.started) await spendReaction(combat, combatant);
    await resolveRow(message, combatantId, ROW_STATE.USED, option.name, option.reactionId);
    return true;
  } finally {
    busy.delete(key);
    refreshVisibleReactionCards();
  }
}

export async function skipReactionFromCard({ message, combatantId } = {}) {
  const { flag, row, combatant } = rowOf(message, combatantId);
  if (!flag || !row) return false;
  if (combatant && !ownsTurn(combatant)) return false;
  await resolveRow(message, combatantId, ROW_STATE.SKIPPED);
  return true;
}
