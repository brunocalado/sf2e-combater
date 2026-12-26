/*!
 * SF2e Combater
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */
import { MODULE_ID } from "../constants.js";
import { collectionValues } from "../foundry-data.js";
import { t } from "../i18n.js";
import { intelLedgerView, isNpcIntelTarget } from "../rules/intel-ledger.js";
import { componentEnabled, intelAccessAllowed, playerAccessAllowed } from "../settings.js";
import { ownsTurn } from "../state/turn-controls.js";
import { openIntelWindow } from "./intel-window.js";
import { openRecallKnowledgeIntelWindow } from "./recall-knowledge.js";
import { recallKnowledgeAwaitsRuling, recallKnowledgeWaitingText } from "./recall-knowledge-flow.js";

const BUTTON_CLASS = `${MODULE_ID}-combatant-intel`;
// The GM's quick edit button: its own class, so the player button logic never touches it.
const GM_BUTTON_CLASS = `${MODULE_ID}-combatant-intel-gm`;
// The player's Recall Knowledge, while Combater is disabled for players and their panel can't offer it.
const RECALL_BUTTON_CLASS = `${MODULE_ID}-combatant-recall`;

// api.turn, handed over at registration: its module imports this one.
let turnApi = null;

function rootElement(html) {
  const HTMLElementCtor = globalThis.HTMLElement;
  if (typeof HTMLElementCtor !== "function") return null;
  if (html instanceof HTMLElementCtor) return html;
  if (html?.[0] instanceof HTMLElementCtor) return html[0];
  if (html?.element instanceof HTMLElementCtor) return html.element;
  return null;
}

function combatantList(combat) {
  return collectionValues(combat?.combatants);
}

function combatantById(combat, id) {
  if (!id) return null;
  return combat?.combatants?.get?.(id)
    ?? combatantList(combat).find((combatant) => String(combatant?.id) === String(id))
    ?? null;
}

function combatantToken(combatant) {
  return combatant?.token?.object
    ?? combatant?.token
    ?? combatant?.tokenDocument
    ?? combatant?.document?.token
    ?? null;
}

function combatantActor(combatant) {
  return combatant?.actor
    ?? combatant?.token?.actor
    ?? combatant?.token?.object?.actor
    ?? combatant?.tokenDocument?.actor
    ?? combatant?.document?.actor
    ?? null;
}

function tokenHidden(token) {
  const document = token?.document ?? token;
  return token?.hidden === true
    || document?.hidden === true
    || token?.visible === false
    || token?.isVisible === false;
}

function combatantHidden(combatant) {
  const document = combatant?.document ?? combatant;
  return combatant?.hidden === true || document?.hidden === true;
}

function playerCanSeeCombatant(combatant) {
  if (globalThis.game?.user?.isGM === true) return true;
  const token = combatantToken(combatant);
  const visible = typeof combatant?.visible === "boolean"
    ? combatant.visible
    : !combatantHidden(combatant);
  return visible && !tokenHidden(token);
}

function unknownCombatantName() {
  return globalThis.game?.i18n?.localize?.("COMBATANT.Unknown") || "Unknown";
}

export function combatantNameIsHidden(combatant) {
  if (globalThis.game?.user?.isGM === true) return false;
  if (!globalThis.game?.pf2e?.settings?.tokens?.nameVisibility) return false;
  if (combatant?.playersCanSeeName === false) return true;
  const token = combatantToken(combatant);
  const document = token?.document ?? token;
  return document?.playersCanSeeName === false;
}

function rowCombatantName(row) {
  return String(row?.querySelector?.(".token-name .name, .combatant-name .name, .name")?.textContent ?? "")
    .trim();
}

function combatantDisplayName(combatant, row = null) {
  const visibleRowName = rowCombatantName(row);
  if (visibleRowName) return visibleRowName;
  if (combatantNameIsHidden(combatant)) return unknownCombatantName();
  const token = combatantToken(combatant);
  const document = token?.document ?? token;
  return combatant?.name ?? token?.name ?? document?.name ?? combatantActor(combatant)?.name ?? unknownCombatantName();
}

function intelTargetForCombatant(combatant, row = null) {
  const actor = combatantActor(combatant);
  const token = combatantToken(combatant);
  if (!actor) return null;
  return {
    id: combatant?.id ?? token?.id ?? actor.id,
    displayName: combatantDisplayName(combatant, row),
    name: combatantDisplayName(combatant, row),
    actor,
    token: {
      id: token?.id ?? token?.document?.id ?? null,
      img: combatant?.img ?? token?.document?.texture?.src ?? token?.texture?.src ?? actor.img ?? "",
    },
  };
}

function combatantIntelView(combatant, row = null) {
  const target = intelTargetForCombatant(combatant, row);
  if (!target || !isNpcIntelTarget(target) || !playerCanSeeCombatant(combatant)) return null;
  const view = intelLedgerView({
    isGM: globalThis.game?.user?.isGM === true,
    intelTargets: [target],
  });
  return view.visible && view.editable !== true && view.entries.some((entry) => entry.hasRevealed)
    ? view
    : null;
}

// The intel this user holds about a token's creature, in or out of combat; null with nothing revealed.
export function tokenIntelView(token) {
  if (!intelAccessAllowed()) return null;
  const document = token?.document ?? token;
  const actor = document?.actor ?? null;
  return actor ? combatantIntelView({ id: document.id, actor, token: document, name: document.name }) : null;
}

function rowCombatantId(row) {
  return row?.dataset?.combatantId
    ?? row?.getAttribute?.("data-combatant-id")
    ?? row?.querySelector?.("[data-combatant-id]")?.getAttribute?.("data-combatant-id")
    ?? null;
}

function activeCombatTrackerCombat() {
  return globalThis.ui?.combat?.viewed ?? globalThis.ui?.combat?.combat ?? globalThis.game?.combat ?? null;
}

function currentCombatTrackerRow(combatantId) {
  const root = rootElement(globalThis.ui?.combat?.element)
    ?? globalThis.document?.querySelector?.("#combat-tracker, #combat");
  return Array.from(root?.querySelectorAll("[data-combatant-id], li.combatant") ?? [])
    .find((candidate) => String(rowCombatantId(candidate)) === String(combatantId)) ?? null;
}

function combatantIntelViewById(combatantId) {
  const combat = activeCombatTrackerCombat();
  return combatantIntelView(combatantById(combat, combatantId), currentCombatTrackerRow(combatantId));
}

// Asked one by one: .token-name holds .combatant-controls, so a selector list would match it first
// and put the button on a line of its own.
function rowSlot(row) {
  return row.querySelector(".combatant-controls") ?? row.querySelector(".token-name") ?? row;
}

function insertButton(row, view, combatantId) {
  row.querySelector(`.${BUTTON_CLASS}`)?.remove();
  const button = document.createElement("button");
  button.type = "button";
  button.className = BUTTON_CLASS;
  button.dataset.tooltip = view.tooltip;
  button.setAttribute("aria-label", t("Intel.PlayerTooltip", "View Recall Knowledge facts the GM has revealed."));
  button.innerHTML = `<i class="fa-solid fa-brain"></i>`;
  button.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    openIntelWindow(view, { mode: "view", viewProvider: () => combatantIntelViewById(combatantId) });
  });

  rowSlot(row).append(button);
}

// Who would recall knowledge about this row's creature: the player's creature whose turn it is, else their
// assigned character. Null when the row gets no button. Not on their own creatures, nor on one they can't
// see: a hidden token's row must look like that of a token merely out of sight.
function recallForCombatant(combat, combatant) {
  if (playerAccessAllowed() || !combatantActor(combatant) || ownsTurn(combatant) || !playerCanSeeCombatant(combatant)) return null;
  const token = combatantToken(combatant);
  const tokenUuid = (token?.document ?? token)?.uuid;
  const current = combat?.started ? combat.combatant : null;
  const actor = current?.actor && ownsTurn(current) ? current.actor : globalThis.game?.user?.character;
  return actor && turnApi?.recallOffer(actor.uuid, tokenUuid)
    ? { actor, tokenUuid, targetActorUuid: combatantActor(combatant).uuid }
    : null;
}

// Spends the action once the check is rolled, as the panel's step does: a GM who never rules must not
// leave a free roll behind. Out of the roller's turn there is no action to count.
async function recallFromTracker({ actor, tokenUuid, targetActorUuid }) {
  // Until the ruling, a second roll would be free of the block a failure brings.
  if (recallKnowledgeAwaitsRuling(actor.uuid, targetActorUuid)) {
    globalThis.ui?.notifications?.info?.(recallKnowledgeWaitingText());
    return;
  }
  const turn = () => {
    const { combat } = globalThis.game;
    return [combat?.id, combat?.round, combat?.turn].join("|");
  };
  // The turn that paid for the roll; none out of the roller's turn.
  let paid = null;
  let spending = Promise.resolve();
  const onGMLeft = async () => {
    await spending;
    if (!paid) return true;
    return paid.turn === turn() && await turnApi.spend(paid.id, -1);
  };
  if (!await turnApi.recall(actor.uuid, tokenUuid, { onGMLeft })) return;
  const current = globalThis.game?.combat?.combatant;
  if (current?.actor?.uuid !== actor.uuid) return;
  try {
    const at = turn();
    spending = turnApi.spend(current.id, 1).then((spent) => { if (spent) paid = { id: current.id, turn: at }; });
    await spending;
  } catch (error) {
    globalThis.console?.warn?.(`${MODULE_ID} | Action tracking failed`, error);
    globalThis.ui?.notifications?.warn?.(t("ActionTracker.SaveFailed", "Action completed, but its tracker update failed. Adjust the tracker manually."));
  }
}

function insertRecallButton(row, recall) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = RECALL_BUTTON_CLASS;
  // The creature goes unnamed: the tracker may be hiding its name.
  const label = t("RecallKnowledge.TrackerButton", "Recall Knowledge about this creature as {actor}", { actor: recall.actor.name });
  button.dataset.tooltip = label;
  button.setAttribute("aria-label", label);
  button.innerHTML = `<i class="fa-solid fa-book-open"></i>`;
  button.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    recallFromTracker(recall);
  });
  // A row also opens its creature's sheet on a double-click.
  button.addEventListener("dblclick", (event) => event.stopPropagation());
  rowSlot(row).append(button);
}

function decorateTrackerRows(root, combat) {
  const seen = new Set();
  for (const row of root.querySelectorAll("[data-combatant-id], li.combatant")) {
    const id = rowCombatantId(row);
    if (!id || seen.has(String(id))) continue;
    seen.add(String(id));
    const combatant = combatantById(combat, id);
    row.querySelector(`.${RECALL_BUTTON_CLASS}`)?.remove();
    const recall = recallForCombatant(combat, combatant);
    if (recall) insertRecallButton(row, recall);
    const view = combatantIntelView(combatant, row);
    if (view) insertButton(row, view, id);
    else row.querySelector(`.${BUTTON_CLASS}`)?.remove();
  }
}

// The GM's quick Intel editor for an NPC row (the same window Recall Knowledge opens).
function insertGmButton(row, actor) {
  row.querySelector(`.${GM_BUTTON_CLASS}`)?.remove();
  const button = document.createElement("button");
  button.type = "button";
  button.className = GM_BUTTON_CLASS;
  const label = t("Intel.GmQuickEdit", "Edit Intel for this creature");
  button.dataset.tooltip = label;
  button.setAttribute("aria-label", label);
  button.innerHTML = `<i class="fa-solid fa-brain"></i>`;
  button.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    openRecallKnowledgeIntelWindow(actor, { preselectIdentity: false });
  });
  rowSlot(row).append(button);
}

function decorateGmTrackerRows(root, combat) {
  const seen = new Set();
  for (const row of root.querySelectorAll("[data-combatant-id], li.combatant")) {
    const id = rowCombatantId(row);
    if (!id || seen.has(String(id))) continue;
    seen.add(String(id));
    const actor = combatantActor(combatantById(combat, id));
    if (actor && isNpcIntelTarget({ actor })) insertGmButton(row, actor);
    else row.querySelector(`.${GM_BUTTON_CLASS}`)?.remove();
  }
}

function clearIntelButtons(app, html) {
  const root = rootElement(html) ?? rootElement(app?.element);
  for (const button of root?.querySelectorAll?.(`.${BUTTON_CLASS}, .${GM_BUTTON_CLASS}, .${RECALL_BUTTON_CLASS}`) ?? []) button.remove();
}

function decorateCombatTracker(app, html) {
  if (!componentEnabled("intel")) return clearIntelButtons(app, html);
  if (globalThis.game?.user?.isGM === true) {
    const root = rootElement(html) ?? rootElement(app?.element);
    if (root) decorateGmTrackerRows(root, app?.viewed ?? app?.combat ?? globalThis.game?.combat ?? null);
    return;
  }
  if (!intelAccessAllowed()) return;
  const root = rootElement(html) ?? rootElement(app?.element);
  if (!root) return;
  const combat = app?.viewed ?? app?.combat ?? globalThis.game?.combat ?? null;
  decorateTrackerRows(root, combat);
}

/** Re-render the tracker's Intel buttons after revealed intel changes. */
export function refreshCombatTrackerIntel() {
  globalThis.ui?.combat?.render?.(true);
}

// The players' buttons depend on what they can see, and a creature coming into view redraws no tracker.
// The hook fires on every frame of a move, before tokens show or hide: look once it is over.
let sightTimer = null;
let seenCombatants = "";
function followSight() {
  if (globalThis.game?.user?.isGM === true || !intelAccessAllowed()) return;
  globalThis.clearTimeout(sightTimer);
  sightTimer = globalThis.setTimeout(() => {
    const seen = combatantList(activeCombatTrackerCombat()).filter(playerCanSeeCombatant).map((combatant) => combatant.id).join();
    if (seen === seenCombatants) return;
    seenCombatants = seen;
    refreshCombatTrackerIntel();
  }, 200);
}

export function registerCombatTrackerIntel({ turn = null } = {}) {
  turnApi = turn;
  Hooks.on("renderCombatTracker", decorateCombatTracker);
  Hooks.on("sightRefresh", followSight);
}
