/*!
 * SF2e Combater
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */
import { MODULE_ID } from "../constants.js";
import { chatCard } from "../chat-card.js";
import { actorConditions, collectionValues } from "../foundry-data.js";
import { actionBudget, quickenedEligible, turnActionPool } from "../engine/action/budget.js";
import { slugify } from "../engine/action/text.js";
import { isMinion } from "../rules/summoned-creatures.js";
import { includedMoveCount, readChatAction, readFreeStand } from "./chat-action-cost.js";
import { isUntrackedMessage } from "./untracked-uses.js";
import { t } from "../i18n.js";
import { movementActionsSpent } from "./token-refresh.js";
import { canvasMovementEntries, recordedMovementIds } from "./canvas-movement.js";

const executionScopes = new Map();
let conditionQueue = Promise.resolve();

function actorDocument(context) {
  return context?.actor?.document ?? context?.combatant?.actor ?? context?.actor;
}

// Not by the turn's index: a creature that joins or leaves above the current one moves it mid-turn.
function turnMatches(snapshot, combat, combatantId = combat?.combatant?.id) {
  return Boolean(snapshot && combat?.started && snapshot.round === combat.round
    && snapshot.combatantId === combatantId);
}

function activeConditions(actor) {
  return actorConditions(actor).filter((item) => !item.system?.expired
    && (item.active !== false || (item.slug ?? item.system?.slug) === "slowed"));
}

function quickenedConditions(actor) {
  return activeConditions(actor).filter((item) => (item.slug ?? item.system?.slug) === "quickened");
}

function quickenedAllowance(actor) {
  const configured = quickenedConditions(actor).map((item) => item.flags?.[MODULE_ID]?.quickenedAllowed).filter(Array.isArray);
  if (configured.length) return [...new Set(configured.flat())];
  // The condition alone has no restrictions. Recognize the native Haste effect;
  // other sources need the GM to supply their permitted actions.
  const haste = collectionValues(actor?.itemTypes?.effect).some((item) => !item.isExpired && !item.system?.expired
    && ["haste", "spell-effect-haste", "effect-haste"].includes(item.slug ?? item.system?.slug));
  return haste ? ["strike", "stride"] : [];
}

function conditionProfile(actor, stunned = null) {
  const conditions = activeConditions(actor);
  const value = (slug) => slug === "stunned" && stunned !== null ? stunned : Math.max(0, ...conditions.filter((item) => (item.slug ?? item.system?.slug) === slug)
    .map((item) => Number(item.value ?? item.system?.value?.value) || 1));
  return {
    minion: isMinion(actor),
    conditions: { slugs: ["slowed", "stunned", "quickened"].filter((slug) => value(slug)), values: {
      slowed: value("slowed"), stunned: value("stunned"), quickened: value("quickened"),
    } },
    stunnedDuration: conditions.some((item) => (item.slug ?? item.system?.slug) === "stunned"
      && item.system?.value?.isValued === false),
  };
}

// Stunned already took its actions in this round: the GM went back a turn, or the page was loaded again.
function paidStunned(combatant, round) {
  const paid = combatant?.flags?.[MODULE_ID]?.stunnedPaid;
  return paid?.round >= round ? paid : null;
}

export function createTurnSnapshot(combat, { round = combat?.round, turn = combat?.turn, key, combatant = combat?.turns?.[turn] ?? combat?.combatant } = {}) {
  if (turn === null || turn === undefined) return null;
  if (!combatant || !(round > 0)) return null;
  const actor = combatant.actor;
  const paid = paidStunned(combatant, round);
  // The value went down when the turn began. The same turn, started again, still lost those actions.
  const pool = turnActionPool(conditionProfile(actor, paid?.round === round ? paid.value : null));
  return {
    key: key ?? globalThis.foundry?.utils?.randomID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    combatantId: combatant.id, actorId: actor?.id, tokenId: combatant.tokenId ?? combatant.token?.id,
    sceneId: combatant.sceneId ?? combatant.token?.parent?.id,
    round, turn, pool, quickenedAllowed: quickenedAllowance(actor), stunnedPaid: Boolean(paid),
    movementStartIds: recordedMovementIds(combatant),
  };
}

// Stunned goes down by the actions it took as the turn began (Player Core p.439). Once per turn, by
// the active GM's client; with no GM connected the value waits, as every other turn change does.
async function payStunned(combat, snapshot) {
  const combatant = combat?.combatant;
  const actor = combatant?.actor;
  const { pool } = snapshot ?? {};
  const game = globalThis.game;
  if (!game?.user || game.users?.activeGM?.id !== game.user.id || !actor || !(pool?.stunned > 0) || pool.stunnedDuration
    || snapshot.stunnedPaid || paidStunned(combatant, snapshot.round)) return;
  const conditions = activeConditions(actor).filter((item) => (item.slug ?? item.system?.slug) === "stunned"
    && item.id && !item.inMemoryOnly);
  if (!conditions.length) return;
  // A turn that was running when the module was updated has no base in its record.
  const lost = Math.min(pool.stunned, (pool.base ?? 3) + Number(pool.quickened > 0));
  // First the record, then the value: a turn started twice must not pay twice.
  await combatant.update({ [`flags.${MODULE_ID}.stunnedPaid`]: { round: snapshot.round, value: pool.stunned } }, { turnEvents: false });
  // Overlapping instances go down together, or the weaker one would be charged again.
  for (const item of conditions) {
    const value = Number(item.value ?? item.system?.value?.value) || 1;
    await game.pf2e.ConditionManager.updateConditionValue(item.id, actor, Math.max(0, value - lost));
  }
  const left = pool.stunned - lost;
  const data = { value: pool.stunned, lost, left };
  const whisper = [...game.users].filter((user) => actor.testUserPermission?.(user, "OWNER")).map((user) => user.id);
  await globalThis.ChatMessage.create({
    speaker: globalThis.ChatMessage.getSpeaker?.({ token: combatant.token, actor }),
    content: await chatCard({
      icon: "fa-solid fa-stars", title: combatant.name,
      text: left > 0
        ? t("ActionTracker.StunnedLowered", "Stunned {value} took {lost} actions from this turn. Now stunned {left}.", data)
        : t(lost === 1 ? "ActionTracker.StunnedEndedOne" : "ActionTracker.StunnedEnded",
          lost === 1 ? "Stunned {value} took {lost} action from this turn. No longer stunned." : "Stunned {value} took {lost} actions from this turn. No longer stunned.", data),
    }),
    whisper,
  });
}

export function currentActionTurn(combat = globalThis.game?.combat) {
  const snapshot = combat?.flags?.[MODULE_ID]?.actionTurn;
  return turnMatches(snapshot, combat) ? snapshot : null;
}

function speakerMatches(message, snapshot) {
  const speaker = message?.speaker ?? {};
  if (speaker.token) return speaker.token === snapshot.tokenId
    && (!speaker.scene || !snapshot.sceneId || speaker.scene === snapshot.sceneId);
  return Boolean(speaker.actor && speaker.actor === snapshot.actorId);
}

export function chatActionEntry(message, combat = globalThis.game?.combat) {
  const snapshot = currentActionTurn(combat);
  if (!snapshot || !speakerMatches(message, snapshot) || isUntrackedMessage(message)) return null;
  const entry = readChatAction(message) ?? readFreeStand(message);
  if (!entry) return null;
  const scope = executionScopes.get(snapshot.actorId);
  return { ...entry, turnKey: snapshot.key, ...(scope?.turnKey === snapshot.key ? { executionId: scope.id } : {}) };
}

function receiptData(context, snapshot) {
  const stored = actorDocument(context)?.flags?.[MODULE_ID]?.actionReceipts;
  return stored?.turnKey === snapshot.key ? stored : {
    turnKey: snapshot.key, entries: {}, normalAdjustment: 0, quickenedAdjustment: 0,
    quickenedAllowed: null,
  };
}

// Whether this turn's receipts say the step happened: true, false once undone, null when they hold
// nothing about it (another turn, no encounter, or it never ran). The turn is on the receipts as a
// whole, not on each entry.
export function trackedStepHappened(context, instanceId) {
  const snapshot = currentActionTurn();
  if (!snapshot || context?.combat?.id !== globalThis.game?.combat?.id || context?.combatant?.id !== snapshot.combatantId) return null;
  const entry = receiptData(context, snapshot).entries?.[instanceId];
  return entry ? entry.reverted !== true : null;
}

// A delayed turn resumes only once its creature has chosen where to return. One
// still waiting when its own slot comes round again lost that turn and starts fresh.
export function resumesDelayedTurn(delay, round) {
  return Boolean(delay?.afterId) && (round === delay.round
    || (round === delay.round + 1 && delay.afterId !== delay.originalPreviousId));
}

function forecastActionContext(context, combat) {
  const actor = actorDocument(context);
  const index = combat.turns.findIndex((entry) => entry.id === context.combatant.id);
  const delay = combat.turns[index]?.flags?.[MODULE_ID]?.delayedTurn;
  const expectedRound = combat.round + Number(index <= combat.turn);
  const resumesDelay = resumesDelayedTurn(delay, expectedRound);
  const pool = resumesDelay ? delay.pool : turnActionPool(conditionProfile(actor));
  const quickenedAllowed = resumesDelay && delay.quickenedAllowed?.length ? delay.quickenedAllowed : quickenedAllowance(actor);
  return {
    ...context,
    turnActionPool: pool,
    quickenedAllowed,
    // Off-turn movement, chat, and the previous turn's receipts cannot spend the
    // actions this actor is expected to regain at their next turn's start.
    actionsSpent: { movement: 0, normal: 0, quickened: 0, total: 0 },
    actionTracker: {
      forecast: true, turnKey: null, executionIds: [], entries: [],
      pool, nextTurnPool: pool, budget: pool, quickenedAllowed, quickenedPending: false,
    },
  };
}

export function trackedActionContext(context, { combat = globalThis.game?.combat, messages = globalThis.game?.messages } = {}) {
  if (!context || context.combat?.id !== combat?.id) return context;
  if (combat?.started && combat.combatant?.id && context.combatant?.id
    && context.combatant.id !== combat.combatant.id) return forecastActionContext(context, combat);
  const snapshot = currentActionTurn(combat);
  if (!snapshot || snapshot.combatantId !== context.combatant?.id) return context;
  const receipts = receiptData(context, snapshot);
  const entries = Object.entries(receipts.entries ?? {})
    .filter(([, entry]) => !entry.reverted)
    .map(([executionId, entry]) => ({ ...entry, executionId }));
  const allExecutionIds = Object.keys(receipts.entries ?? {});
  const executionIds = allExecutionIds.filter((id) => !receipts.entries[id].reverted);
  const coveredMessages = new Set(entries.flatMap((entry) => entry.messageIds ?? []));
  const seenMessages = new Set();
  const cards = [];
  for (const message of collectionValues(messages)) {
    const entry = message.flags?.[MODULE_ID]?.actionSpend;
    if (!entry || entry.turnKey !== snapshot.key || seenMessages.has(message.id)) continue;
    seenMessages.add(message.id);
    if (coveredMessages.has(message.id) || (entry.executionId && allExecutionIds.includes(entry.executionId))) continue;
    // An ability/spell card may produce a follow-up check. Spend the card only.
    const card = entry.phase === "roll" && cards.findLast((candidate) =>
      (entry.origin ? candidate.origin === entry.origin : candidate.slug === entry.slug)
      && (!candidate.rolled || candidate.spell));
    if (card) { card.rolled = true; continue; }
    const copy = { ...entry };
    entries.push(copy);
    if (entry.phase === "card") cards.push(copy);
  }
  const canvasEntries = canvasMovementEntries(combat.combatant, [
    ...(snapshot.movementStartIds ?? []),
    ...Object.values(receipts.entries ?? {}).flatMap((entry) => entry.movementIds ?? []),
  ]);
  const movement = canvasEntries?.length ?? Math.max(0, Number(context.actionsSpent?.movement) || 0);
  // A matching movement card can describe the same canvas action. Match modes so
  // a Fly card cannot hide a separate walking Stride; managed moves are excluded by ID.
  const reportedMovement = new Map();
  for (const entry of entries.filter((entry) => entry.movement && !entry.canvasExcluded)) {
    reportedMovement.set(entry.slug, (reportedMovement.get(entry.slug) ?? 0) + entry.cost);
  }
  // An action with its own Stride (Doctor's Visitation, Covering Flare) covers that many walking moves.
  for (const entry of entries.filter((entry) => entry.includedMoves > 0)) {
    reportedMovement.set("stride", (reportedMovement.get("stride") ?? 0) + entry.includedMoves);
  }
  const unreported = canvasEntries ?? Array.from({ length: movement }, () => ({ cost: 1, slug: "stride", movement: true }));
  for (const entry of unreported) {
    const covered = reportedMovement.get(entry.slug) ?? 0;
    if (covered > 0) reportedMovement.set(entry.slug, covered - 1);
    else entries.push(entry);
  }
  // Removing Prone is a Stand. When a Stand was already counted (Combater's own, or PF2e's card),
  // that removal is the same Stand, not a second one.
  let stands = entries.filter((entry) => entry.slug === "stand" && !entry.proneRemoval).length;
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    if (!entries[index].proneRemoval) continue;
    if (stands > 0) { stands -= 1; entries.splice(index, 1); }
  }
  const quickenedAllowed = receipts.quickenedAllowed
    ?? (snapshot.quickenedAllowed?.length ? snapshot.quickenedAllowed : quickenedAllowance(actorDocument(context)));
  const total = entries.reduce((sum, entry) => sum + entry.cost, 0);
  const eligible = entries.filter((entry) => entry.cost > 0 && quickenedEligible(entry, entry.cost, { quickenedAllowed }));
  const quickenedAdjustment = receipts.quickenedAdjustment ?? 0;
  const quickened = Math.min(Math.max(0, snapshot.pool.quickenedActions - quickenedAdjustment), eligible.length);
  const quickenedExecutionIds = eligible.slice(0, quickened).map((entry) => entry.executionId).filter(Boolean);
  const normalSpent = Math.max(0, total - quickened + (receipts.normalAdjustment ?? 0));
  const quickenedSpent = Math.max(0, quickened + quickenedAdjustment);
  // Show newly gained quickened immediately without changing actions regained at turn start.
  const nextTurnPool = turnActionPool(conditionProfile(actorDocument(context)));
  const quickenedPending = snapshot.pool.quickened === 0 && nextTurnPool.quickened > 0;
  const tracked = {
    ...context, turnActionPool: snapshot.pool, quickenedAllowed,
    actionsSpent: { movement, normal: normalSpent, quickened: quickenedSpent, total: normalSpent + quickenedSpent },
    actionTracker: { turnKey: snapshot.key, executionIds, quickenedExecutionIds, entries, pool: snapshot.pool, nextTurnPool, quickenedAllowed, quickenedPending,
      stunnedPaid: snapshot.stunnedPaid === true || Boolean(paidStunned(combat.combatant, snapshot.round)) },
  };
  tracked.actionTracker.budget = actionBudget(tracked);
  return tracked;
}

export function beginTrackedExecution(context, step) {
  const snapshot = currentActionTurn();
  if (!snapshot || context?.combat?.id !== globalThis.game?.combat?.id || context?.combatant?.id !== snapshot.combatantId) return () => {};
  let finish;
  const done = new Promise((resolve) => { finish = resolve; });
  // The token's movements before this step runs: any new one afterwards was made by this step,
  // even when Foundry commits it under an id other than the one we asked for.
  const movementBefore = new Set(recordedMovementIds(globalThis.game?.combat?.combatant));
  const scope = { id: step.instanceId, turnKey: snapshot.key, done, movementBefore };
  executionScopes.set(snapshot.actorId, scope);
  return () => {
    if (executionScopes.get(snapshot.actorId) === scope) executionScopes.delete(snapshot.actorId);
    finish();
  };
}

export function isExecutingStep(actor) {
  return executionScopes.has(actor?.id);
}

async function writeReceipts(context, snapshot, patch) {
  const actor = actorDocument(context);
  if (typeof actor?.update !== "function" || !snapshot) return;
  const current = receiptData(context, snapshot);
  // A new turn drops the last one's receipts. Replace them whole instead of deleting each: the server
  // forgets the first change made to a newly placed unlinked token, so it ignores a request to delete
  // what that change wrote, and the old receipt would count in every later turn.
  if (actor.flags?.[MODULE_ID]?.actionReceipts?.turnKey !== snapshot.key) {
    await actor.update({
      [`flags.${MODULE_ID}.actionReceipts`]: foundry.data.operators.ForcedReplacement.create({ ...current, ...patch }),
    });
  } else {
    await actor.update(Object.fromEntries(Object.entries(patch).map(([key, value]) => [`flags.${MODULE_ID}.actionReceipts.${key}`, value])));
  }
}

export async function recordTrackedExecution(context, step, result) {
  try {
    await persistTrackedExecution(context, step, result);
  } catch (error) {
    // The action already happened. A tracking failure must not make it retryable.
    console.warn(`${MODULE_ID} | Action tracking failed`, error);
    globalThis.ui?.notifications?.warn?.(t("ActionTracker.SaveFailed", "Action completed, but its tracker update failed. Adjust the tracker manually."));
  }
}

async function persistTrackedExecution(context, step, result) {
  const snapshot = currentActionTurn();
  if (result?.status !== "done" || !snapshot || context?.combat?.id !== globalThis.game?.combat?.id
    || context?.combatant?.id !== snapshot.combatantId || !step?.instanceId
    || (context.actionTracker?.turnKey && context.actionTracker.turnKey !== snapshot.key)) return;
  const action = step.action ?? step;
  const cost = Number(step.actionCost ?? step.cost ?? action.actionCost ?? action.cost);
  // A free action (0) still gets a receipt: its move and chat card are this step, not a Stride or another action.
  if (!(cost >= 0 && cost <= 3)) return;
  const revertMovementIds = (result.patch?.execution?.revert?.ops ?? []).filter((op) => op.kind === "movement").flatMap((op) => op.movementIds ?? []);
  const scope = executionScopes.get(snapshot.actorId);
  const movedDuringStep = scope?.id === step.instanceId && scope.movementBefore
    ? recordedMovementIds(globalThis.game?.combat?.combatant).filter((id) => !scope.movementBefore.has(id))
    : [];
  const actor = actorDocument(context);
  const previous = receiptData(context, snapshot).entries?.[step.instanceId];
  // The panel records a step again after it finishes, when its scope is gone. Keep the moves the
  // first record saw, or that Stride is counted a second time.
  const recordedMovementIdsForStep = previous && !previous.reverted ? previous.movementIds ?? [] : [];
  const movementIds = [...new Set([...recordedMovementIdsForStep, ...revertMovementIds, ...movedDuringStep])];
  const isMove = Boolean(action.requiresDestination) || ["stride", "step"].includes(action.slug);
  // An action with its own Stride that Combater didn't move for (Doctor's Visitation): the move
  // the player makes for it is part of this action.
  const includedMoves = isMove || action.source === "strike" || movementIds.length
    ? 0 : includedMoveCount(action.item ?? action.effectiveItem ?? action);
  const entry = {
    cost, slug: action.source === "strike" ? "strike" : action.slug, label: action.name ?? "",
    movement: Boolean(action.requiresDestination && !action.teleport),
    canvasExcluded: Boolean(context.actionTracker),
    messageIds: (result.patch?.execution?.revert?.ops ?? []).filter((op) => op.kind === "chat").map((op) => op.messageId),
    // A Stride run by Combater is this receipt; its canvas movement must not count as another.
    movementIds,
    ...(includedMoves ? { includedMoves } : {}),
    // Foundry merges this object into a stored receipt. A step run again after its undo must clear
    // the old receipt's `reverted`, or the new run spends nothing (issue #21).
    reverted: false,
  };
  if (previous && JSON.stringify(previous) === JSON.stringify(entry)) return;
  if (actor?.flags?.[MODULE_ID]?.actionReceipts?.turnKey === snapshot.key) {
    await writeReceipts(context, snapshot, { [`entries.${step.instanceId}`]: entry });
  } else {
    await writeReceipts(context, snapshot, { entries: { [step.instanceId]: entry } });
  }
}

export async function refundTrackedExecution(context, step) {
  const snapshot = currentActionTurn();
  if (!snapshot || context?.combatant?.id !== snapshot.combatantId || context.combat?.id !== globalThis.game?.combat?.id
    || (context.actionTracker?.turnKey && context.actionTracker.turnKey !== snapshot.key)) return;
  const entry = receiptData(context, snapshot).entries?.[step?.instanceId];
  if (entry) await writeReceipts(context, snapshot, { [`entries.${step.instanceId}.reverted`]: true });
}

export async function adjustTrackedActions(context, pool, delta) {
  const snapshot = currentActionTurn();
  if (!snapshot || context?.actionTracker?.turnKey !== snapshot.key || !["normal", "quickened"].includes(pool)) return;
  const current = receiptData(context, snapshot);
  await writeReceipts(context, snapshot, { [`${pool}Adjustment`]: (current[`${pool}Adjustment`] ?? 0) + delta });
}

export async function setQuickenedAllowance(context, slugs) {
  const snapshot = currentActionTurn();
  if (globalThis.game?.user?.isGM !== true || !context?.actionTracker) return;
  const quickenedAllowed = [...new Set(slugs.map(slugify).filter(Boolean))];
  const actor = actorDocument(context);
  const conditions = quickenedConditions(actor).filter((item) => item.id);
  // Keep the GM's choice with this application, so new turns retain it but a
  // later Quickened condition from another source starts with its own restrictions.
  if (conditions.length && typeof actor?.updateEmbeddedDocuments === "function") {
    await actor.updateEmbeddedDocuments("Item", conditions.map((item) => ({
      _id: item.id, [`flags.${MODULE_ID}.quickenedAllowed`]: quickenedAllowed,
    })));
  }
  if (snapshot && context.actionTracker.turnKey === snapshot.key
    && context.combatant?.id === snapshot.combatantId && currentActionTurn()?.key === snapshot.key) {
    await writeReceipts(context, snapshot, { quickenedAllowed });
  }
}

export function registerActionTrackerHooks(refresh) {
  const hooks = globalThis.Hooks;
  hooks.on("preUpdateCombat", (combat, changed, options = {}) => {
    if (!("turn" in changed || "round" in changed)) return;
    // Players may only change turn and round: any flag we add makes the server reject their End
    // turn. Their turn changes go through the GM instead (see turn-controls.js).
    if (globalThis.game?.user?.isGM !== true) return;
    let snapshot = createTurnSnapshot(combat, {
      round: Object.hasOwn(changed, "round") ? changed.round : combat.round,
      turn: Object.hasOwn(changed, "turn") ? changed.turn : combat.turn,
      ...(options.combaterNextCombatantId ? { combatant: combat.combatants.get(options.combaterNextCombatantId) } : {}),
    });
    const previous = combat.flags?.[MODULE_ID]?.actionTurn;
    if (snapshot && previous?.round === snapshot.round && previous.combatantId === snapshot.combatantId) {
      snapshot = { ...previous, turn: snapshot.turn };
    }
    changed[`flags.${MODULE_ID}.actionTurn`] = snapshot;
  });
  // Removing the creature whose turn it is hands the turn to the next one without an update of the
  // encounter. Write the turn it moved to, so the next creature starts it like any other.
  hooks.on("combatTurnChange", (combat) => {
    if (globalThis.game?.user?.isActiveGM !== true || !combat?.started || !combat.combatant || currentActionTurn(combat)) return;
    combat.update({ round: combat.round, turn: combat.turn }, { diff: false })
      .catch((error) => console.warn(`${MODULE_ID} | Turn tracking failed`, error));
  });
  hooks.on("preCreateChatMessage", (message) => {
    // Marked, so the card stays uncounted once the use that posted it is over.
    if (isUntrackedMessage(message) && message.flags?.[MODULE_ID]?.untracked !== true) message.updateSource({ [`flags.${MODULE_ID}.untracked`]: true });
    const entry = chatActionEntry(message);
    if (entry) message.updateSource({ [`flags.${MODULE_ID}.actionSpend`]: entry });
    else if (message.flags?.[MODULE_ID]?.actionSpend) message.updateSource({ [`flags.${MODULE_ID}.actionSpend`]: null });
  });
  hooks.on("preUpdateChatMessage", (message, changed) => {
    const existing = message.flags?.[MODULE_ID]?.actionSpend;
    if (!existing || existing.phase !== "card" || !("content" in changed || "flavor" in changed)) return;
    let item;
    try { item = message.item; } catch (_error) { /* Keep the saved cost if the origin disappeared. */ }
    const entry = readChatAction({
      content: changed.content ?? message.content,
      flavor: changed.flavor ?? message.flavor,
      flags: message.flags, item,
    });
    // Spell variants can replace a card's cost. Preserve its original turn identity.
    if (entry) changed[`flags.${MODULE_ID}.actionSpend`] = { ...existing, ...entry };
  });
  for (const event of ["createChatMessage", "updateChatMessage", "deleteChatMessage"]) {
    hooks.on(event, (message) => {
      if (message.flags?.[MODULE_ID]?.actionSpend) refresh("chat-actions");
    });
  }
  hooks.on("ready", async () => {
    const combat = globalThis.game?.combat;
    if (!combat?.started || currentActionTurn(combat) || globalThis.game?.users?.activeGM?.id !== globalThis.game?.user?.id) return;
    await combat.update({ [`flags.${MODULE_ID}.actionTurn`]: createTurnSnapshot(combat) });
  });
  hooks.on("updateCombat", (combat, changed) => {
    if (!changed.flags?.[MODULE_ID]?.actionTurn && !changed[`flags.${MODULE_ID}.actionTurn`]) return;
    refresh("chat-actions");
    const snapshot = currentActionTurn(combat);
    conditionQueue = conditionQueue.then(() => payStunned(combat, snapshot))
      .catch((error) => console.warn(`${MODULE_ID} | Lowering Stunned failed`, error));
  });
  // Standing up takes an action: removing Prone on the creature's own turn (token HUD, sheet,
  // condition panel) counts as a Stand.
  hooks.on("deleteItem", (item, _options, userId) => {
    if ((item.slug ?? item.system?.slug) !== "prone" || item.type !== "condition") return;
    const authority = globalThis.game?.users?.activeGM?.id ?? userId;
    if (authority !== globalThis.game?.user?.id) return;
    const actor = item.actor ?? item.parent;
    const snapshot = currentActionTurn();
    const combatant = globalThis.game?.combat?.combatant;
    if (!snapshot || !actor || combatant?.actor !== actor) return;
    const context = { actor, combatant, combat: globalThis.game.combat };
    const entry = { cost: 1, slug: "stand", label: t("ActionTracker.Stand", "Stand"), proneRemoval: true };
    conditionQueue = conditionQueue.then(async () => {
      if (currentActionTurn()?.key !== snapshot.key) return;
      const id = `prone-${item.id ?? Date.now()}`;
      const sameTurn = actor.flags?.[MODULE_ID]?.actionReceipts?.turnKey === snapshot.key;
      await writeReceipts(context, snapshot, sameTurn ? { [`entries.${id}`]: entry } : { entries: { [id]: entry } });
      refresh("chat-actions");
    }).catch((error) => console.warn(`${MODULE_ID} | Stand tracking failed`, error));
  });
  for (const event of ["createItem", "updateItem", "deleteItem"]) {
    hooks.on(event, (item, ...args) => {
      if ((item.slug ?? item.system?.slug) !== "stunned") return;
      const userId = args.at(-1);
      const authority = globalThis.game?.users?.activeGM?.id ?? userId;
      if (authority !== globalThis.game?.user?.id) return;
      const actor = item.actor ?? item.parent;
      const snapshot = currentActionTurn();
      if (!snapshot || globalThis.game?.combat?.combatant?.actor !== actor) return;
      // A value waits for the next turn's actions (Player Core p.439). Stunned for a time and without a
      // value means the creature can't act: it keeps no action.
      if (!conditionProfile(actor).stunnedDuration) { refresh("chat-actions"); return; }
      const scope = executionScopes.get(snapshot.actorId);
      conditionQueue = conditionQueue.then(async () => {
        // Its running activity finishes first, and that execution's receipt must be saved.
        if (scope?.turnKey === snapshot.key) await scope.done;
        if (currentActionTurn()?.key !== snapshot.key || !conditionProfile(actor).stunnedDuration) return;
        const context = {
          actor, combatant: globalThis.game.combat.combatant, combat: globalThis.game.combat,
          actionsSpent: { movement: movementActionsSpent() },
        };
        const receipts = receiptData(context, snapshot);
        const budget = actionBudget(trackedActionContext(context));
        await writeReceipts(context, snapshot, {
          normalAdjustment: (receipts.normalAdjustment ?? 0) + budget.normalActions,
          quickenedAdjustment: (receipts.quickenedAdjustment ?? 0) + budget.quickenedActions,
        });
        refresh("chat-actions");
      }).catch((error) => console.warn(`${MODULE_ID} | Stunned action tracking failed`, error));
    });
  }
}
