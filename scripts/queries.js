/*!
 * SF2e Combater
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */
// How clients ask each other for things, over Foundry's own queries (CONFIG.queries, User#query).
// main.js registers the handlers; this module holds the transport and the typed callers. Every
// request* resolves to null when the GM can't be reached or doesn't answer; canReachGM, read before
// asking, tells the two apart. requestTurnControl lets the GM's own error through instead.
//
// Any client can send any registered query with any data, and the sender the server names is the only
// part it can't choose. So a handler authorizes on `context.user`, never on an id in the payload, and
// refuses when there is no sender.
//
// Nor does anything in a request tell a click from a console call. Only a real one leaves evidence behind:
// a roll by that user, a ruling the GM just gave. A handler that writes what the player couldn't looks for
// it on the GM's client and uses it once. The dice stay with the player, as in the system itself, so a
// forged roll passes, but gets no more than a real one. No accident sends these; they are checked because
// this module counts actions for the table, and some of them write on other players' characters.
//
// Sharing a draft plan needs no answer, so game.socket could carry it. It goes as a query too, because
// one transport is simpler than two and the manifest then needs no "socket": true.

import { MODULE_ID } from "./constants.js";

const PROMPT_TIMEOUT = 10 * 60 * 1000; // a person has to answer a dialog
const ACTION_TIMEOUT = 30 * 1000; // the client only has to do something

let handlers = {};

/** Every client registers every handler: Foundry won't send a query its own client doesn't know. */
export function registerQueries(table) {
  handlers = table;
  for (const [name, handler] of Object.entries(table)) globalThis.CONFIG.queries[`${MODULE_ID}.${name}`] = handler;
}

/**
 * A handler that only answers a named sender, on a GM's client. User#query reaches any active user,
 * so without this a player could open the GM's dialogs on another player's screen. For the prompts,
 * which a player's own client also opens when no GM is connected.
 */
export function gmOnly(handler) {
  return (data, context) => {
    if (globalThis.game?.user?.isGM !== true || !context?.user) throw new Error("Only a GM's client answers this request.");
    return handler(data, context);
  };
}

/** Whether this client can ask the GM for something: one is connected, and it may send queries. */
export function canReachGM() {
  const { user, users } = globalThis.game ?? {};
  return Boolean(users?.activeGM && (user?.isGM || user?.hasPermission("QUERY_USER")));
}

// The server only watches the sender: when the target drops out Foundry never settles the query, and
// the caller would wait out the whole timeout. So the disconnection is raced against the answer.
async function queryUser(target, name, data, timeout) {
  if (target.id === globalThis.game.user.id) return handlers[name](data, { user: globalThis.game.user });
  const { Hooks } = globalThis;
  let hook;
  const gone = new Promise((_resolve, reject) => {
    hook = Hooks.on("userConnected", (user, connected) => {
      if (user.id === target.id && !connected) reject(Object.assign(new Error(`${target.name} has disconnected.`), { disconnected: true }));
    });
  });
  try {
    return await Promise.race([target.query(`${MODULE_ID}.${name}`, data, { timeout }), gone]);
  } finally {
    Hooks.off("userConnected", hook);
  }
}

// A GM answers their own request, active or not; anyone else asks the active GM. `onDisconnect` is the
// answer when that GM drops out, for a caller that must tell it from a GM who gave none.
async function askGM(name, data, timeout, onDisconnect = null) {
  const { user, users } = globalThis.game ?? {};
  const gm = user?.isGM ? user : users?.activeGM;
  if (!gm) return null;
  try {
    return await queryUser(gm, name, data, timeout);
  } catch (error) {
    return error.disconnected && onDisconnect ? onDisconnect : null;
  }
}

// Only the active GM may do these, so another GM asks too.
async function askActiveGM(name, data) {
  const gm = globalThis.game?.users?.activeGM;
  return gm ? queryUser(gm, name, data, ACTION_TIMEOUT) : null;
}

/** Run a turn control. Rejects with the GM's reason when it was refused; null without a GM. */
export async function requestTurnControl(args) {
  return askActiveGM("turnControl", args);
}

/** Record a reaction prompt row as used or skipped (players can't edit the GM's chat card). */
export async function requestReactionPromptResolve(args = {}) {
  try {
    return await askActiveGM("reactionPromptResolve", args);
  } catch (_error) {
    return null;
  }
}

/** The Retch save DC: a number or { cancelled: true }. */
export async function requestRetchDc(args = {}) {
  return askGM("promptRetchDc", args, PROMPT_TIMEOUT);
}

/** The GM's ruling on the rolled Retch save: { succeeded, critical } or { cancelled: true }. */
export async function requestRetchResult(args = {}) {
  return askGM("promptRetchResult", args, PROMPT_TIMEOUT);
}

/** The GM's ruling on a Recall Knowledge roll, or { completed: false, disconnected: true } if they dropped out. */
export async function requestRecallKnowledgeResolution(args = {}) {
  return askGM("resolveRecallKnowledge", args, PROMPT_TIMEOUT, { completed: false, disconnected: true });
}

/** The Aid DC, once the player has picked the check: { dc } or { cancelled: true }. */
export async function requestAidDc(args = {}) {
  return askGM("promptAidDc", args, PROMPT_TIMEOUT);
}

/** The assisted recovery flat check DC: { dc }, { autoEnd: true } or { cancelled: true }. */
export async function requestRecoveryDc(args = {}) {
  return askGM("promptRecoveryDc", args, PROMPT_TIMEOUT);
}

/** Put Effect: Aid on an ally the player doesn't own: true or false. */
export async function requestApplyAidEffect(args = {}) {
  return askGM("applyAidEffect", args, ACTION_TIMEOUT);
}

/** Create an SF2e automation effect (Iomedae's Shield) on an actor the player doesn't own: true or false. */
export async function requestApplySf2eEffect(args = {}) {
  return askGM("applySf2eEffect", args, ACTION_TIMEOUT);
}

/** End an ally's persistent damage after a successful assisted recovery: true or false. */
export async function requestEndPersistentDamage(args = {}) {
  return askGM("endPersistentDamage", args, ACTION_TIMEOUT);
}

export async function requestLiveEngineMatrixPing(args = {}) {
  return askGM("liveEngineMatrixPing", args, ACTION_TIMEOUT);
}

/** GM: show the player who rolled what a knowledge check revealed. False when they can't be reached. */
export async function requestShowKnowledgeReveal(userId, args = {}) {
  const target = globalThis.game?.users?.get?.(userId);
  if (!target) return false;
  try {
    await queryUser(target, "showKnowledgeReveal", args, ACTION_TIMEOUT);
    return true;
  } catch (_error) {
    return false;
  }
}

/** Send a draft plan to every connected GM without waiting for them. False when none can be reached. */
export function shareDraftPlan(payload) {
  if (!canReachGM()) return false;
  const gms = globalThis.game.users.filter((user) => user.isGM && user.active);
  globalThis.foundry.documents.User.queryMany(gms, `${MODULE_ID}.receiveSharedDraft`, payload, { timeout: ACTION_TIMEOUT })
    .then((results) => {
      for (const [user, result] of results) {
        if (result.status === "rejected") console.warn(`${MODULE_ID} | ${user.name} did not receive the shared plan`, result.reason);
      }
    })
    .catch((error) => console.warn(`${MODULE_ID} | Plan sharing failed`, error));
  return true;
}
