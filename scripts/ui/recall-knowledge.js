/*!
 * SF2e Combater
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */
import { MODULE_ID, TOOLKIT_ID } from "../constants.js";
import { collectionValues } from "../foundry-data.js";
import { t } from "../i18n.js";
import { SETTINGS, settingOrDefault } from "../settings.js";
import { requestShowKnowledgeReveal } from "../queries.js";
import {
  NONE_FACT_ID,
  PARTY_INTEL_AUDIENCE,
  describeIntelChanges,
  falseInformationKnownBy,
  intelAudienceOptions,
  intelCategoryLabel,
  intelKnowerId,
  intelLedgerView,
  readIntelFalseInformation,
  readKnownIntelLedger,
  saveIntelDecision,
} from "../rules/intel-ledger.js";
import {
  normalizeRecallKnowledgeOutcome,
  recallKnowledgeDcMatrix,
  recallKnowledgeFailsNext,
  recallKnowledgeQuestion,
  recallKnowledgeQuestionSet,
  RECALL_KNOWLEDGE_SECTIONS,
  recordRecallKnowledgeAttempt,
  resetRecallKnowledgeAttempt,
} from "../rules/recall-knowledge.js";
import {
  isRecallKnowledgeMatrixMessage,
  recallKnowledgeDegreeFromTotal,
  recallKnowledgeDieResultFromMessage,
  recallKnowledgeHasDubiousKnowledge,
  recallKnowledgeOutcomeFromMessage,
  recallKnowledgeRollRows,
} from "../engine/execution/recall-knowledge.js";

function escapeHtml(value) {
  return globalThis.foundry?.utils?.escapeHTML
    ? globalThis.foundry.utils.escapeHTML(String(value ?? ""))
    : String(value ?? "");
}

function dialogApi() {
  return globalThis.foundry?.applications?.api?.DialogV2 ?? null;
}

export async function buttonChoice({ title, content, choices, contentIsHtml = false, classes = [], icon = null, width = null, render = null }) {
  const dialog = dialogApi();
  if (typeof dialog?.wait !== "function") return null;
  const options = {
    classes: [MODULE_ID, TOOLKIT_ID, "sf-window", ...classes, "themed", "theme-dark"],
    window: { title, ...(icon ? { icon } : {}) },
    ...(width ? { position: { width, height: "auto" } } : {}),
    ...(typeof render === "function" ? { render } : {}),
    content: contentIsHtml ? String(content ?? "") : `<p>${escapeHtml(content)}</p>`,
    buttons: [
      ...choices.map((choice) => ({
        action: choice.id,
        label: escapeHtml(choice.label),
        class: ["sf-btn", choice.primary === true ? "is-primary" : "", choice.class].filter(Boolean).join(" "),
        ...(choice.icon ? { icon: String(choice.icon) } : {}),
        ...(choice.default === true ? { default: true } : {}),
      })),
      { action: "cancel", label: t("Dialog.Cancel", "Cancel"), class: "sf-btn" },
    ],
    rejectClose: false,
  };
  const result = await dialog.wait(options).catch(() => "cancel");
  return result && result !== "cancel" ? choices.find((choice) => choice.id === result) ?? null : null;
}

// Each question as a card: what it reveals, and whether the party already knows all of it (from
// the party's own ledger only, so nothing hidden leaks).
//
// In the section variant the roll is secret, so the second section a critical success grants is
// picked up front too: the answer comes back as `bonus` on the chosen question.
export async function promptRecallKnowledgeQuestion({
  targetName = "",
  targetActor = null,
  attempt = 1,
  rollerActor = null,
  questions = recallKnowledgeQuestionSet(),
  bonusPick = questions === RECALL_KNOWLEDGE_SECTIONS,
  ask = recallKnowledgeQuestionDialog,
} = {}) {
  const shared = { targetName, targetActor, rollerActor };
  const first = await ask({
    ...shared,
    questions,
    prompt: t("RecallKnowledge.QuestionAttempt", "Attempt {attempt} · what are you trying to recall?", { attempt }),
  });
  if (!first || !bonusPick) return first;
  const second = await ask({
    ...shared,
    questions: questions.filter((question) => question.id !== first.id),
    prompt: t("RecallKnowledge.QuestionBonus", "{first} picked · and if it's a critical success?", { first: first.label }),
  });
  return second ? { ...first, bonus: second.id } : null;
}

function recallKnowledgeQuestionDialog({ targetName = "", targetActor = null, rollerActor = null, questions = [], prompt = "" } = {}) {
  // What this roller already knows: the party's intel plus their own. A falsehood they believe counts,
  // or its missing "Already known" would give it away.
  const rollerId = intelKnowerId(rollerActor);
  const knowers = rollerId ? [rollerId] : [];
  const ledger = targetActor ? readKnownIntelLedger(targetActor, knowers) : {};
  const believed = new Set((targetActor ? readIntelFalseInformation(targetActor) : [])
    .filter((record) => record.revealed === true && falseInformationKnownBy(record, knowers))
    .map((record) => record.category));
  const known = (question) => question.categories.every((category) => believed.has(category) || ledger[category] === true
    || (Array.isArray(ledger[category]) && ledger[category].length > 0));
  const reveals = (question) => question.categories.map((category) => intelCategoryLabel(category)).join(" · ");
  const header = `<div class="rk-question-head">
    <i class="fa-solid fa-brain" inert></i>
    <div>
      <strong>${escapeHtml(targetName || t("RecallKnowledge.QuestionTarget", "This creature"))}</strong>
      <span class="sf-hint">${escapeHtml(prompt)}</span>
    </div>
  </div>`;
  return buttonChoice({
    title: t("RecallKnowledge.QuestionTitle", "Recall Knowledge Question"),
    icon: "fa-solid fa-brain",
    width: 460,
    content: header,
    contentIsHtml: true,
    classes: ["sf2e-combater-rk-question"],
    choices: questions.map((question) => ({
      ...question,
      icon: question.icon,
      class: ["rk-question-option", known(question) ? "is-known" : ""].filter(Boolean).join(" "),
    })),
    render: (_event, dialog) => {
      const root = dialog?.element ?? _event?.target?.element;
      for (const question of questions) {
        const button = root?.querySelector?.(`button[data-action="${question.id}"]`);
        if (!button || button.querySelector(".rk-question-reveals")) continue;
        const detail = document.createElement("small");
        detail.className = "rk-question-reveals";
        detail.textContent = known(question)
          ? t("RecallKnowledge.QuestionKnown", "Already known: {categories}", { categories: reveals(question) })
          : reveals(question);
        button.append(detail);
      }
    },
  });
}

async function documentFromUuid(uuid) {
  if (!uuid || typeof globalThis.fromUuid !== "function") return null;
  return globalThis.fromUuid(uuid);
}

function requesterCanUseActor(actor, requester) {
  if (!requester) return false;
  if (requester.isGM === true) return true;
  const owner = globalThis.CONST?.DOCUMENT_OWNERSHIP_LEVELS?.OWNER ?? 3;
  if (typeof actor?.testUserPermission === "function") {
    return actor.testUserPermission(requester, owner);
  }
  return Number(actor?.ownership?.[requester.id] ?? actor?.ownership?.default ?? 0) >= Number(owner);
}

// False facts a save shows to players who didn't see them before.
function newlyShownLies({ actor, falseChanges }) {
  const stored = new Map(readIntelFalseInformation(actor).map((record) => [record.id, record]));
  return [
    ...(falseChanges?.added ?? []).filter((record) => record.revealed === true),
    ...(falseChanges?.changed ?? []).flatMap((edit) => {
      const record = stored.get(edit.id);
      return edit.revealed === true && record?.revealed === false ? [{ ...record, ...edit }] : [];
    }),
  ];
}

// Who to tell that a save taught them something: every player for the party, a character's owners
// otherwise. A falsehood counts like a true fact, for whoever believes it: told apart, it would be no
// secret. Read before the save, while "what they knew" is still the old state.
export function intelRevealRecipients(decision, {
  users = collectionValues(globalThis.game?.users),
  actors = globalThis.game?.actors,
  describe = describeIntelChanges,
} = {}) {
  const players = users.filter((user) => user?.isGM !== true && user?.active !== false && user?.id);
  const owner = globalThis.CONST?.DOCUMENT_OWNERSHIP_LEVELS?.OWNER ?? 3;
  const owns = (user, actor) => (typeof actor?.testUserPermission === "function"
    ? actor.testUserPermission(user, owner)
    : Number(actor?.ownership?.[user.id] ?? actor?.ownership?.default ?? 0) >= owner);
  const recipients = new Map();
  for (const entry of Array.isArray(decision) ? decision : []) {
    const audiences = Array.isArray(entry?.audiences) && entry.audiences.length
      ? entry.audiences.map(String)
      : [PARTY_INTEL_AUDIENCE];
    const forParty = audiences.includes(PARTY_INTEL_AUDIENCE);
    const learnedFacts = Object.values(entry?.added ?? {}).some((ids) => ids?.length);
    const lies = newlyShownLies(entry ?? {});
    if ((forParty && (learnedFacts || (entry?.details !== undefined
      && describe(entry.actor, { details: entry.details }).some((change) => change.kind === "revealed"))))
      || lies.some((record) => !record.knownBy.length)) {
      for (const user of players) recipients.set(user.id, null);
    }
    for (const id of new Set([...(learnedFacts && !forParty ? audiences : []), ...lies.flatMap((record) => record.knownBy)])) {
      const character = actors?.get?.(id);
      // Saved for the party, a true fact is announced as the party's. So is a lie only one of them believes.
      const name = forParty ? null : String(entry.audienceNames?.[id] ?? character?.name ?? "") || character?.name || "";
      for (const user of players) {
        if (character && owns(user, character) && !recipients.has(user.id)) recipients.set(user.id, name);
      }
    }
  }
  return [...recipients].map(([userId, character]) => ({ userId, character }));
}

// The player's notice names no creature and no fact: the token may be mystified, and what they now
// know is in their Intel, in the form they are allowed to see it.
function tellPlayersAboutReveal(recipients) {
  for (const { userId, character } of recipients) {
    const notice = character
      ? t("Intel.PlayerLearnedCharacter", "{character} learned something new about a creature. Open its Intel to see it.", { character })
      : t("Intel.PlayerLearnedParty", "The party learned something new about a creature. Open its Intel to see it.");
    requestShowKnowledgeReveal(userId, { notice });
  }
}

async function saveRecallKnowledgeIntel(decision) {
  if (!Array.isArray(decision)) return false;
  try {
    const recipients = intelRevealRecipients(decision);
    for (const notice of await saveIntelDecision(decision)) globalThis.ui?.notifications?.info?.(notice);
    tellPlayersAboutReveal(recipients);
    globalThis.ui?.combat?.render?.(true);
    return true;
  } catch (error) {
    globalThis.console?.warn?.(`${MODULE_ID} | Failed to update Recall Knowledge intel`, error);
    globalThis.ui?.notifications?.warn?.(t("Intel.SaveFailed", "Could not update intel ledger."));
    return false;
  }
}

function recallKnowledgeAttemptActors(additionalActors = null) {
  const combatantActors = collectionValues(globalThis.game?.combat?.combatants).flatMap((combatant) => [
    combatant?.actor,
    combatant?.token?.actor,
    combatant?.token?.document?.actor,
  ]);
  const canvasActors = collectionValues(globalThis.canvas?.tokens).flatMap((token) => [
    token?.actor,
    token?.document?.actor,
  ]);
  return [...new Set([
    ...collectionValues(additionalActors),
    ...collectionValues(globalThis.game?.actors),
    globalThis.game?.user?.character,
    ...combatantActors,
    ...canvasActors,
  ].filter(Boolean))];
}

export async function resetRecallKnowledgeAttemptsForTarget(target, { actors = null, confirm = true } = {}) {
  if (globalThis.game?.user?.isGM !== true || !target) return 0;
  if (confirm) {
    const choice = await buttonChoice({
      title: t("Intel.ResetAttemptsTitle", "Reset Recall Knowledge Attempts"),
      content: t(
        "Intel.ResetAttemptsConfirm",
        "Reset all Recall Knowledge attempts against {target}? This restores first-attempt DCs and removes failure blocks.",
        { target: target?.name ?? "NPC" },
      ),
      width: 440,
      choices: [{ id: "reset", label: t("Intel.ResetAttempts", "Reset RK attempts"), primary: true }],
    });
    if (!choice) return 0;
  }
  try {
    let resetCount = 0;
    for (const actor of recallKnowledgeAttemptActors(actors)) {
      if (await resetRecallKnowledgeAttempt(actor, target)) resetCount += 1;
    }
    if (resetCount > 0) {
      globalThis.ui?.notifications?.info?.(t(
        "Intel.AttemptsReset",
        "Reset Recall Knowledge attempts against {target} for {count} actor(s).",
        { target: target?.name ?? "NPC", count: resetCount },
      ));
    } else {
      globalThis.ui?.notifications?.info?.(t(
        "Intel.NoAttemptsToReset",
        "No tracked Recall Knowledge attempts against {target}.",
        { target: target?.name ?? "NPC" },
      ));
    }
    globalThis.ui?.combat?.render?.(true);
    return resetCount;
  } catch (error) {
    globalThis.console?.warn?.(`${MODULE_ID} | Failed to reset Recall Knowledge attempts`, error);
    globalThis.ui?.notifications?.warn?.(t("Intel.ResetAttemptsFailed", "Could not reset Recall Knowledge attempts."));
    return 0;
  }
}

// What the player asked, for the GM's intel window: the question's categories are highlighted there.
export function recallKnowledgeIntelRequest({ actor = null, payload = {}, outcome = null } = {}) {
  const question = recallKnowledgeQuestion(payload.question);
  if (!question) return null;
  const result = normalizeRecallKnowledgeOutcome(outcome);
  // Section variant: a critical success also answers the second section the player picked.
  const bonus = result === "criticalsuccess" ? recallKnowledgeQuestion(payload.bonusQuestion) : null;
  const asked = bonus && bonus.id !== question.id ? [question, bonus] : [question];
  return {
    actorName: String(actor?.name ?? payload.actorName ?? ""),
    // The roller: what they learn is theirs unless the GM shares it with the party.
    actorId: intelKnowerId(actor),
    question: question.id,
    questionLabel: asked.map((entry) => entry.label).join(" + "),
    categories: [...new Set(asked.flatMap((entry) => entry.categories))],
    outcome: normalizeRecallKnowledgeOutcome(outcome),
    attempt: Math.max(1, Number(payload.attempt) || 1),
  };
}

export async function openRecallKnowledgeIntelWindow(target, {
  openWindow = null,
  preselectIdentity = true,
  falseInformationContext = null,
  request = null,
  audience = null,
} = {}) {
  if (globalThis.game?.user?.isGM !== true || !target) return false;
  // A Recall Knowledge result is the roller's to know; the GM can switch it to the whole party,
  // or have every result start there (setting).
  const rollerAudience = settingOrDefault(SETTINGS.recallKnowledgeToParty, false) === true ? null : request?.actorId;
  const intelAudience = String(audience ?? rollerAudience ?? PARTY_INTEL_AUDIENCE) || PARTY_INTEL_AUDIENCE;
  const baseView = intelLedgerView({
    isGM: true,
    intelAudience,
    intelTargets: [{ actor: target, name: target?.name, id: target?.id, uuid: target?.uuid }],
  });
  const view = {
    ...baseView,
    intelAudience,
    intelAudiences: [intelAudience],
    audienceOptions: intelAudienceOptions(target, {
      extra: request?.actorId ? [{ id: request.actorId, label: request.actorName }] : [],
    }),
    ...(request ? { request } : {}),
    entries: (baseView.entries ?? []).map((entry) => {
      const existingFalseInformation = entry.falseInformation ?? [];
      const revealCategory = falseInformationContext?.category ?? null;
      const hasPreparedMatchingFact = Boolean(revealCategory && existingFalseInformation.some(
        (record) => record.category === revealCategory && record.revealed === false,
      ));
      // The row where the GM writes the falsehood opens by itself, unless one was prepared for it.
      // What is added there is stored with these.
      const falseDraft = falseInformationContext && !hasPreparedMatchingFact ? {
        sourceActorUuid: falseInformationContext.actorUuid ?? "",
        sourceActorName: falseInformationContext.actorName ?? "",
        category: falseInformationContext.category ?? "traits",
        question: falseInformationContext.question ?? "",
        attempt: falseInformationContext.attempt ?? 1,
        createdAt: new Date().toISOString(),
        // Only the character who critically failed believes it.
        knownBy: falseInformationContext.actorId ? [falseInformationContext.actorId] : [],
      } : null;
      const identityId = entry.availableFacts?.identity?.[0]?.id;
      const falseInformationRevealCategory = falseInformationContext?.category ?? null;
      const requestedCategories = request?.categories ?? [];
      if (!identityId || !preselectIdentity) {
        return { ...entry, falseDraft, falseInformationRevealCategory, requestedCategories };
      }
      const current = entry.values?.identity;
      const identity = current === true || (Array.isArray(current) && current.length)
        ? current
        : [identityId];
      return {
        ...entry,
        falseDraft,
        falseInformationRevealCategory,
        requestedCategories,
        values: { ...entry.values, identity },
        // Kept when the GM picks a different audience in the window.
        preselect: { identity },
      };
    }),
  };
  if (!view.visible || !view.entries?.length) return false;
  try {
    const resolvedOpenWindow = typeof openWindow === "function"
      ? openWindow
      : (await import("./intel-window.js")).openIntelWindow;
    await resolvedOpenWindow(view, {
      mode: "edit",
      onSave: saveRecallKnowledgeIntel,
      onResetAttempts: resetRecallKnowledgeAttemptsForTarget,
    });
    return true;
  } catch (error) {
    globalThis.console?.warn?.(`${MODULE_ID} | Failed to open Recall Knowledge intel`, error);
    globalThis.ui?.notifications?.warn?.(t("Intel.OpenFailed", "Could not open Recall Knowledge intel."));
    return false;
  }
}

const DEGREE_LABELS = {
  criticalsuccess: "Critical Success",
  success: "Success",
  failure: "Failure",
  criticalfailure: "Critical Failure",
};
const CHAT_DEGREE_CLASSES = [
  "is-applicable",
  "is-lore-result",
  ...Object.keys(DEGREE_LABELS).flatMap((outcome) => [
    `rk-degree-${outcome}`,
    `rk-broad-${outcome}`,
    `rk-specific-${outcome}`,
  ]),
];
const recallKnowledgeChatDecorations = new Map();
let recallKnowledgeChatHooksRegistered = false;

function recallKnowledgeDcResults(row, matrix, dieResult) {
  const entry = (kind, label, dc) => Number.isFinite(dc) ? {
    kind,
    label,
    dc,
    outcome: recallKnowledgeDegreeFromTotal(row?.total, dc, dieResult),
  } : null;
  if (row?.kind === "lore") {
    return [
      entry("broad", "Broad", matrix?.broadLoreDc),
      entry("specific", "Specific", matrix?.specificLoreDc),
    ].filter(Boolean);
  }
  return matrix?.skills?.includes?.(row?.slug)
    ? [entry("standard", "", matrix?.standardDc)].filter(Boolean)
    : [];
}

function recallKnowledgeDegreeClasses(results) {
  if (!results.length) return "";
  if (results.length === 1) return `is-applicable rk-degree-${results[0].outcome}`;
  return `is-applicable is-lore-result ${results
    .map((result) => `rk-${result.kind}-${result.outcome}`)
    .join(" ")}`;
}

export function recallKnowledgeCalculatedOutcomes(rows, matrix, dieResult) {
  const sourcesByOutcome = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    for (const result of recallKnowledgeDcResults(row, matrix, dieResult)) {
      if (!DEGREE_LABELS[result.outcome]) continue;
      const source = result.kind === "standard"
        ? `${row.label} vs standard DC ${result.dc}`
        : `${row.label} vs ${result.label.toLowerCase()} Lore DC ${result.dc}`;
      const sources = sourcesByOutcome.get(result.outcome) ?? [];
      sources.push(source);
      sourcesByOutcome.set(result.outcome, sources);
    }
  }
  return Object.keys(DEGREE_LABELS)
    .filter((outcome) => sourcesByOutcome.has(outcome))
    .map((outcome) => ({
      outcome,
      label: DEGREE_LABELS[outcome],
      sources: sourcesByOutcome.get(outcome),
    }));
}

export function recallKnowledgeChatRowDecorations(rows, matrix, dieResult) {
  return (Array.isArray(rows) ? rows : []).map((row) => {
    const results = recallKnowledgeDcResults(row, matrix, dieResult);
    return {
      slug: row.slug,
      classes: recallKnowledgeDegreeClasses(results).split(/\s+/).filter(Boolean),
      outcomes: results.filter((result) => DEGREE_LABELS[result.outcome]).map(({ label, outcome }) => ({ label, outcome })),
      tooltip: results
        .map((result) => `${result.label || row.label}: ${DEGREE_LABELS[result.outcome] ?? result.outcome}`)
        .join("; "),
    };
  });
}

// The degrees a check reached, under its row: the table has no column to spare for them. The scope
// class on the wrapper brings the chips' colours, since the message around them is the system's.
function outcomeRowHtml(outcomes) {
  const chips = outcomes.map(({ label, outcome }) => degreeChipHtml(outcome, { label: label ? `${label}: ${DEGREE_SHORT[outcome]()}` : DEGREE_LABELS[outcome] }));
  return `<tr class="rk-outcomes-row"><td colspan="4"><div class="${MODULE_ID} ${TOOLKIT_ID} rk-outcomes">${chips.join("")}</div></td></tr>`;
}

function decorateRecallKnowledgeChatElement(element, decorations) {
  const card = element?.matches?.(".sf2e-combater-rk-roll")
    ? element
    : element?.querySelector?.(".sf2e-combater-rk-roll");
  if (!card) return false;
  const bySlug = new Map(decorations.map((entry) => [String(entry.slug), entry]));
  for (const outcomes of card.querySelectorAll?.(".rk-outcomes-row") ?? []) outcomes.remove();
  for (const row of card.querySelectorAll?.("tr[data-skill]") ?? []) {
    row.classList.remove(...CHAT_DEGREE_CLASSES);
    const decoration = bySlug.get(String(row.dataset?.skill ?? ""));
    if (!decoration) continue;
    if (decoration.classes.length) row.classList.add(...decoration.classes);
    if (decoration.tooltip) row.dataset.tooltip = decoration.tooltip;
    else delete row.dataset.tooltip;
    if (decoration.outcomes.length) row.insertAdjacentHTML("afterend", outcomeRowHtml(decoration.outcomes));
  }
  return true;
}

function messageId(message) {
  return String(message?.id ?? message?._id ?? "");
}

function decorateVisibleRecallKnowledgeMessage(id, decorations) {
  const elements = globalThis.document?.querySelectorAll?.("[data-message-id]") ?? [];
  for (const element of elements) {
    if (String(element?.dataset?.messageId ?? "") === id) {
      decorateRecallKnowledgeChatElement(element, decorations);
    }
  }
}

export function setRecallKnowledgeChatDegreeColors(message, { rows, matrix, dieResult } = {}) {
  if (globalThis.game?.user?.isGM !== true) return false;
  const id = messageId(message);
  if (!id) return false;
  const decorations = recallKnowledgeChatRowDecorations(rows, matrix, dieResult);
  recallKnowledgeChatDecorations.set(id, decorations);
  decorateVisibleRecallKnowledgeMessage(id, decorations);
  return true;
}

export function registerRecallKnowledgeChatHooks() {
  if (recallKnowledgeChatHooksRegistered || typeof globalThis.Hooks?.on !== "function") return false;
  globalThis.Hooks.on("renderChatMessageHTML", (message, html) => {
    if (globalThis.game?.user?.isGM !== true) return;
    const decorations = recallKnowledgeChatDecorations.get(messageId(message));
    if (decorations) decorateRecallKnowledgeChatElement(html, decorations);
  });
  globalThis.Hooks.on("deleteChatMessage", (message) => {
    recallKnowledgeChatDecorations.delete(messageId(message));
  });
  recallKnowledgeChatHooksRegistered = true;
  return true;
}

const DEGREE_ORDER = ["criticalfailure", "failure", "success", "criticalsuccess"];
const DEGREE_SHORT = {
  criticalsuccess: () => t("RecallKnowledge.DegreeShort.CriticalSuccess", "Crit success"),
  success: () => t("RecallKnowledge.DegreeShort.Success", "Success"),
  failure: () => t("RecallKnowledge.DegreeShort.Failure", "Fail"),
  criticalfailure: () => t("RecallKnowledge.DegreeShort.CriticalFailure", "Crit fail"),
};

function dcLabel(result) {
  return result.kind === "standard"
    ? t("RecallKnowledge.DcStandard", "DC {dc}", { dc: result.dc })
    : t("RecallKnowledge.DcLore", "{kind} {dc}", { kind: result.label, dc: result.dc });
}

function suggestionText(row, result) {
  return result.kind === "standard"
    ? t("RecallKnowledge.SuggestStandard", "{skill} {total} vs DC {dc}", { skill: row.label, total: row.total, dc: result.dc })
    : t("RecallKnowledge.SuggestLore", "{skill} {total} vs {kind} Lore DC {dc}", { skill: row.label, total: row.total, kind: result.label.toLowerCase(), dc: result.dc });
}

// The GM's decision, laid out: the three DCs, only the checks that apply (best first, each with a
// button per DC it can be checked against), the rest collapsed, and a suggested outcome from the
// best applicable result. Pure, so it can be tested without Foundry.
export function recallKnowledgeOutcomeView({ actor, target, question, bonusQuestion = null, rows, dieResult, matrix } = {}) {
  const bonusLabel = recallKnowledgeQuestion(bonusQuestion)?.label ?? "";
  const allRows = Array.isArray(rows) ? rows : [];
  const checks = allRows.map((row) => {
    const results = recallKnowledgeDcResults(row, matrix, dieResult).filter((result) => DEGREE_LABELS[result.outcome]);
    const best = results.reduce((top, result) => (!top || DEGREE_ORDER.indexOf(result.outcome) > DEGREE_ORDER.indexOf(top.outcome) ? result : top), null);
    return { row, results, best };
  }).filter((entry) => entry.results.length);
  checks.sort((left, right) => DEGREE_ORDER.indexOf(right.best.outcome) - DEGREE_ORDER.indexOf(left.best.outcome)
    || (Number(right.row.total) || 0) - (Number(left.row.total) || 0));
  const top = checks[0] ?? null;
  const applicable = new Set(checks.map((entry) => entry.row.slug));
  const standardSkills = (matrix?.skills ?? []).map((slug) => allRows.find((entry) => entry.slug === slug)?.label ?? slug);
  return {
    actorName: actor?.name ?? "",
    targetName: target?.name ?? "",
    question: recallKnowledgeQuestion(question)?.label ?? question ?? "Recall Knowledge",
    bonusQuestion: bonusLabel ? t("RecallKnowledge.BonusChip", "Critical: + {question}", { question: bonusLabel }) : "",
    attempt: matrix?.attempt ?? 1,
    dieResult,
    dcs: [
      Number.isFinite(matrix?.standardDc) ? { label: standardSkills.join(", ") || t("RecallKnowledge.Standard", "Standard"), dc: matrix.standardDc, note: t("RecallKnowledge.StandardNote", "standard") } : null,
      Number.isFinite(matrix?.broadLoreDc) ? { label: t("RecallKnowledge.BroadLore", "Broad Lore"), dc: matrix.broadLoreDc } : null,
      Number.isFinite(matrix?.specificLoreDc) ? { label: t("RecallKnowledge.SpecificLore", "Specific Lore"), dc: matrix.specificLoreDc } : null,
    ].filter(Boolean),
    checks: checks.map((entry, index) => ({
      slug: entry.row.slug,
      label: entry.row.label,
      rank: Math.max(0, Math.min(4, Number(entry.row.rank) || 0)),
      rankLabel: entry.row.rankLabel,
      modifierLabel: entry.row.modifierLabel,
      total: entry.row.total,
      best: index === 0,
      dcs: entry.results.map((result) => ({
        kind: result.kind,
        dc: result.dc,
        outcome: result.outcome,
        label: `${dcLabel(result)} · ${DEGREE_SHORT[result.outcome]()}`,
        picked: index === 0 && result === entry.best,
        suggestion: suggestionText(entry.row, result),
      })),
    })),
    other: allRows.filter((row) => !applicable.has(row.slug)).map((row) => row.label),
    suggestion: top ? { outcome: top.best.outcome, label: DEGREE_LABELS[top.best.outcome], text: suggestionText(top.row, top.best) } : null,
  };
}

// A degree reads by its icon, its label and the filled chip of a critical; the colour comes last.
const DEGREE_CHIPS = {
  criticalsuccess: { state: "is-good is-filled", icon: "fa-check-double" },
  success: { state: "is-good", icon: "fa-check" },
  failure: { state: "is-bad", icon: "fa-xmark" },
  criticalfailure: { state: "is-bad is-filled", icon: "fa-triangle-exclamation" },
};

function degreeChipHtml(outcome, { label = DEGREE_LABELS[outcome], attributes = "" } = {}) {
  const { state, icon } = DEGREE_CHIPS[outcome];
  return `<span class="sf-state ${state}"${attributes}><i class="fa-solid ${icon}" inert></i>${escapeHtml(label)}</span>`;
}

const suggestedChipHtml = (outcome) => degreeChipHtml(outcome, { attributes: " data-rk-suggested-label" });

export function recallKnowledgeOutcomeContent(details) {
  const view = recallKnowledgeOutcomeView(details);
  const dcCards = view.dcs.map((entry) => `<div class="sf-tile"><b>DC ${escapeHtml(entry.dc)}</b>
      <span>${escapeHtml([entry.label, entry.note].filter(Boolean).join(" · "))}</span></div>`).join("");
  const checks = view.checks.map((check) => `<div class="rk-check${check.best ? " is-best" : ""}" data-rk-check="${escapeHtml(check.slug)}">
      <span class="rk-check-name"><strong>${escapeHtml(check.label)}</strong>
        <span class="sf-tag">${escapeHtml(check.rankLabel)}</span>
        ${check.best ? `<span class="sf-tag rk-best-tag">${escapeHtml(t("RecallKnowledge.Best", "Best"))}</span>` : ""}</span>
      <span class="rk-check-total"><b>${escapeHtml(check.total)}</b><small>${escapeHtml(check.modifierLabel)}</small></span>
      <span class="rk-check-dcs">${check.dcs.map((dc) => `<button type="button" class="sf-btn is-small rk-dc-pick rk-degree-${escapeHtml(dc.outcome)}${dc.picked ? " is-picked" : ""}"
          data-rk-pick data-outcome="${escapeHtml(dc.outcome)}" data-suggestion="${escapeHtml(dc.suggestion)}"
          aria-pressed="${dc.picked ? "true" : "false"}">${dc.picked ? '<i class="fa-solid fa-check"></i> ' : ""}${escapeHtml(dc.label)}</button>`).join("")}</span>
    </div>`).join("");
  const other = view.other.length
    ? `<details class="rk-other"><summary>${escapeHtml(t("RecallKnowledge.OtherSkills", "{count} skills don't apply: {names}", { count: view.other.length, names: view.other.join(", ") }))}</summary></details>`
    : "";
  const suggestion = view.suggestion
    ? `<p class="rk-suggestion" data-rk-suggestion><i class="fa-solid fa-dice-d20"></i>
        <span>${escapeHtml(t("RecallKnowledge.Suggested", "Suggested:"))}</span>${suggestedChipHtml(view.suggestion.outcome)}
        <span data-rk-suggested-text>${escapeHtml(view.suggestion.text)}</span></p>`
    : `<p class="rk-suggestion">${escapeHtml(t("RecallKnowledge.NoApplicable", "No applicable check. Choose the outcome."))}</p>`;
  return `<div class="sf2e-combater-rk-verdict">
    <div class="rk-who">
      <div class="rk-who-text">
        <strong>${escapeHtml(view.actorName)} → ${escapeHtml(view.targetName)}</strong>
        <span class="rk-chips"><span class="sf-tag">${escapeHtml(view.question)}</span>
          ${view.bonusQuestion ? `<span class="sf-tag">${escapeHtml(view.bonusQuestion)}</span>` : ""}
          <span class="sf-tag">${escapeHtml(t("RecallKnowledge.Attempt", "Attempt {number}", { number: view.attempt }))}</span></span>
      </div>
      <div class="sf-tile"><b>${escapeHtml(view.dieResult)}</b><span>d20</span></div>
    </div>
    ${view.dcs.length ? `<div class="rk-dc-cards">${dcCards}</div>` : ""}
    ${view.checks.length ? `<div class="rk-section-title"><span class="sf-label">${escapeHtml(t("RecallKnowledge.ApplicableChecks", "Applicable checks"))}</span>
      <span class="sf-hint">${escapeHtml(t("RecallKnowledge.PickHint", "Click the DC that applies"))}</span></div>
    <div class="rk-checks">${checks}</div>` : ""}
    ${other}
    ${suggestion}
    <p class="sf-hint">${escapeHtml(t("RecallKnowledge.GmHint", "The GM decides which check applies; the outcome is only suggested."))}</p>
  </div>`;
}

// Clicking a DC makes it the applicable check: the suggestion and the highlighted outcome follow.
export function bindRecallKnowledgeVerdict(_event, dialog) {
  const root = dialog?.element ?? dialog;
  const content = root?.querySelector?.(".sf2e-combater-rk-verdict");
  if (!content) return;
  const highlight = (outcome) => {
    for (const button of root.querySelectorAll("footer button[data-action]")) {
      const suggested = button.dataset.action === outcome;
      button.classList.toggle("is-suggested", suggested);
      const icon = button.querySelector(".fa-dice-d20");
      if (suggested && !icon) button.insertAdjacentHTML("afterbegin", '<i class="fa-solid fa-dice-d20"></i> ');
      if (!suggested) icon?.remove();
    }
  };
  for (const pick of content.querySelectorAll("[data-rk-pick]")) {
    pick.addEventListener("click", () => {
      for (const other of content.querySelectorAll("[data-rk-pick]")) {
        const picked = other === pick;
        other.classList.toggle("is-picked", picked);
        other.setAttribute("aria-pressed", picked ? "true" : "false");
        other.querySelector(".fa-check")?.remove();
      }
      pick.insertAdjacentHTML("afterbegin", '<i class="fa-solid fa-check"></i> ');
      const label = content.querySelector("[data-rk-suggested-label]");
      if (label) label.outerHTML = suggestedChipHtml(pick.dataset.outcome);
      const text = content.querySelector("[data-rk-suggested-text]");
      if (text) text.textContent = pick.dataset.suggestion ?? "";
      highlight(pick.dataset.outcome);
    });
  }
}

// Which checks may settle a Recall Knowledge roll without the GM (setting): "standard" is the
// creature's listed skills against its standard DC; "broad" also lets any Lore count at the broad
// Lore DC. The specific Lore DC is never automatic: whether a Lore is that specific is a GM call.
export function recallKnowledgeAutoMode() {
  const mode = String(settingOrDefault(SETTINGS.recallKnowledgeAuto, "off"));
  return ["standard", "broad"].includes(mode) ? mode : "off";
}

// The best degree any allowed check reached, or null when none applies (the GM is asked then).
export function recallKnowledgeAutoOutcome(rows, matrix, dieResult, mode = recallKnowledgeAutoMode()) {
  if (mode !== "standard" && mode !== "broad") return null;
  const kinds = mode === "broad" ? ["standard", "broad"] : ["standard"];
  const outcomes = (Array.isArray(rows) ? rows : [])
    .flatMap((row) => recallKnowledgeDcResults(row, matrix, dieResult))
    .filter((result) => kinds.includes(result.kind) && DEGREE_LABELS[result.outcome])
    .map((result) => result.outcome);
  return outcomes.reduce((best, outcome) => (best === null || DEGREE_ORDER.indexOf(outcome) > DEGREE_ORDER.indexOf(best) ? outcome : best), null);
}

// The Intel save a successful check makes on its own: everything in the asked question's
// categories, plus who the creature is, for the roller or the whole party. Null when the audience
// already knows all of it.
export function recallKnowledgeAutoDecision(target, request, { audience = null, view = null } = {}) {
  const categories = Array.isArray(request?.categories) ? request.categories : [];
  const toParty = settingOrDefault(SETTINGS.recallKnowledgeToParty, false) === true;
  const intelAudience = String(audience ?? (toParty ? null : request?.actorId) ?? PARTY_INTEL_AUDIENCE) || PARTY_INTEL_AUDIENCE;
  const entry = (view ?? intelLedgerView({
    isGM: true,
    intelAudience,
    intelTargets: [{ actor: target, name: target?.name, id: target?.id, uuid: target?.uuid }],
  }))?.entries?.[0];
  if (!entry || !categories.length) return null;
  const known = (category) => new Set((entry.revealedFacts?.[category] ?? []).map((fact) => fact.id));
  const added = Object.fromEntries(["identity", ...categories].flatMap((category) => {
    const have = known(category);
    const available = (entry.availableFacts?.[category] ?? []).map((fact) => fact.id);
    // A creature with no weaknesses: "None" is the answer, and it is worth knowing.
    const ids = (available.length ? available : [NONE_FACT_ID]).filter((id) => !have.has(id));
    return ids.length ? [[category, ids]] : [];
  }));
  if (!Object.keys(added).length) return null;
  return [{
    actor: entry.actor ?? target,
    audiences: [intelAudience],
    audienceNames: intelAudience === PARTY_INTEL_AUDIENCE ? {} : { [intelAudience]: request?.actorName ?? "" },
    added,
    removed: {},
  }];
}

// `onRender` gets the dialog, for a caller that may have to close it.
export function promptRecallKnowledgeOutcome(details, { onRender = () => {} } = {}) {
  const calculatedOutcomes = recallKnowledgeCalculatedOutcomes(details?.rows, details?.matrix, details?.dieResult);
  const calculatedIds = new Set(calculatedOutcomes.map((entry) => entry.outcome));
  const suggested = recallKnowledgeOutcomeView(details).suggestion?.outcome ?? null;
  return buttonChoice({
    title: t("RecallKnowledge.OutcomeTitle", "Recall Knowledge Outcome"),
    icon: "fa-solid fa-book-open",
    width: 660,
    content: recallKnowledgeOutcomeContent(details),
    contentIsHtml: true,
    classes: ["sf2e-combater-rk-outcome-dialog"],
    render: (event, dialog) => {
      bindRecallKnowledgeVerdict(event, dialog);
      onRender(dialog);
    },
    choices: Object.entries(DEGREE_LABELS).map(([id, label]) => ({
      id,
      label,
      class: [
        "rk-outcome",
        `rk-degree-${id}`,
        calculatedIds.has(id) ? "rk-calculated-outcome" : "",
        id === suggested ? "is-suggested" : "",
      ].filter(Boolean).join(" "),
      // Without a default the dialog focuses its first button, "Critical Success".
      ...(id === suggested ? { icon: "fa-solid fa-dice-d20", default: true } : {}),
    })),
  });
}

async function resolveOutcome(payload) {
  const message = payload.messageId ? globalThis.game?.messages?.get?.(payload.messageId) : null;
  let outcome = normalizeRecallKnowledgeOutcome(recallKnowledgeOutcomeFromMessage(message, {
    skill: payload.skill,
    skillLabel: payload.skillLabel,
    dc: payload.dc,
    attempt: payload.attempt,
  }));
  if (outcome) return outcome;
  const choice = await buttonChoice({
    title: t("RecallKnowledge.OutcomeTitle", "Recall Knowledge Outcome"),
    content: t("RecallKnowledge.OutcomeMissing", "Roll outcome could not be read automatically. Choose the result shown in chat."),
    width: 620,
    choices: [
      { id: "criticalsuccess", label: "Critical Success" },
      { id: "success", label: "Success" },
      { id: "failure", label: "Failure" },
      { id: "criticalfailure", label: "Critical Failure" },
    ],
  });
  outcome = normalizeRecallKnowledgeOutcome(choice?.id);
  return outcome;
}

function actorHasDubiousKnowledge(actor) {
  const feats = [
    ...collectionValues(actor?.itemTypes?.feat),
    ...collectionValues(actor?.items),
  ];
  return feats.some((item) => String(item?.slug ?? item?.system?.slug ?? "").toLowerCase() === "dubious-knowledge");
}

export async function adjudicateRecallKnowledgeRequest(payload = {}, {
  openIntel = openRecallKnowledgeIntelWindow,
} = {}) {
  if (globalThis.game?.user?.isGM !== true) return null;
  const actor = await documentFromUuid(payload.actorUuid);
  const target = await documentFromUuid(payload.targetActorUuid);
  if (!actor || !target) return { completed: false, reason: "Recall Knowledge actor or target is unavailable." };
  const outcome = normalizeRecallKnowledgeOutcome(payload.outcome) ?? await resolveOutcome(payload);
  if (!outcome) return { completed: false, reason: "Recall Knowledge outcome was not adjudicated." };
  const message = payload.messageId ? globalThis.game?.messages?.get?.(payload.messageId) : null;
  const dubiousKnowledge = outcome === "failure"
    && (actorHasDubiousKnowledge(actor) || recallKnowledgeHasDubiousKnowledge(message));

  await recordRecallKnowledgeAttempt(actor, target, {
    outcome,
    skill: payload.skill,
    question: payload.question,
  });

  if (outcome === "failure") {
    if (dubiousKnowledge) {
      globalThis.ui?.notifications?.warn?.(t(
        "RecallKnowledge.DubiousKnowledgeGM",
        "Dubious Knowledge: give one correct and one erroneous answer manually. Planner Intel stays unchanged so it cannot reveal which answer is true.",
      ));
    }
    return { completed: true, dubiousKnowledge };
  }
  const request = recallKnowledgeIntelRequest({ actor, payload, outcome });
  if (outcome === "criticalfailure") {
    await openIntel(target, {
      request,
      preselectIdentity: false,
      falseInformationContext: {
        actorUuid: actor.uuid,
        actorId: intelKnowerId(actor),
        actorName: actor.name ?? payload.actorName,
        category: recallKnowledgeQuestion(payload.question)?.categories?.[0] ?? "traits",
        question: payload.question,
        attempt: payload.attempt,
      },
    });
    return { completed: true };
  }

  if (payload.auto === true) {
    const decision = recallKnowledgeAutoDecision(target, request);
    if (!decision) {
      globalThis.ui?.notifications?.info?.(t(
        "RecallKnowledge.AutoNothingNew",
        "Recall Knowledge ({outcome}): {actor} already knows that about {target}.",
        { outcome: DEGREE_LABELS[outcome], actor: actor.name ?? "", target: target.name ?? "" },
      ));
      return { completed: true };
    }
    await saveRecallKnowledgeIntel(decision);
    if (outcome === "criticalsuccess") {
      globalThis.ui?.notifications?.info?.(t(
        "RecallKnowledge.AutoCriticalSuccess",
        "Critical success on Recall Knowledge: {actor} may be owed extra context about {target}.",
        { actor: actor.name ?? "", target: target.name ?? "" },
      ));
    }
    return { completed: true };
  }

  await openIntel(target, { request });
  return { completed: true };
}

function requesterCanUseRollMessage(message, actor, requester) {
  if (!message || !actor || !isRecallKnowledgeMatrixMessage(message)) return false;
  const authorId = message?.author?.id ?? message?.user?.id ?? message?.user ?? null;
  const speakerActorId = message?.speaker?.actor ?? null;
  if (speakerActorId && String(speakerActorId) !== String(actor.id)) return false;
  return requester.isGM === true || String(authorId ?? "") === String(requester.id);
}

// GM side: the rolls already sent for a ruling. A roll gets one, whatever a request says: the same good
// roll could be sent again from a player's console, and with "Resolve without the GM" on each time would
// teach Intel. The flag on the roll keeps that after this GM reloads; the set holds against the roll's own
// author, who can clear the flag. The dice are the player's, as everywhere in the system, so nothing here
// tells a forged roll from a real one.
//
// Every client can read the flag, so it says that the roll was sent and never how the check went.
const ruledRolls = new Set();
const RULED_FLAG = "recallKnowledgeRuled";

function rolledFor(message, { targetActorUuid, question, bonusQuestion = null }) {
  const roll = message.flags[MODULE_ID].recallKnowledgeRoll;
  return roll.targetActorUuid === targetActorUuid && roll.question === question && (roll.bonusQuestion ?? null) === bonusQuestion;
}

// About as long as a GM takes to rule: 3 to 8 seconds.
const rulingPause = () => new Promise((resolve) => { globalThis.setTimeout(resolve, 3000 + Math.random() * 5000); });

// `user` is who asked, as the server names them (or the GM ruling on their own roll).
// The result goes to that player's client: it says that the GM ruled, never how the check went.
export async function resolveRecallKnowledgeRequest(payload = {}, { user, pause = rulingPause } = {}) {
  if (globalThis.game?.user?.isGM !== true) return null;
  const requestedActor = await documentFromUuid(payload.actorUuid);
  if (!requesterCanUseActor(requestedActor, user)) {
    return { completed: false, reason: "Recall Knowledge requester does not own this actor." };
  }

  const actor = requestedActor;
  const target = await documentFromUuid(payload.targetActorUuid);
  if (!target) return { completed: false, reason: "Recall Knowledge target is unavailable." };

  const message = payload.messageId ? globalThis.game?.messages?.get?.(payload.messageId) : null;
  if (!requesterCanUseRollMessage(message, actor, user)) {
    return { completed: false, reason: "Recall Knowledge roll message is unavailable or unauthorized." };
  }
  // Before the DCs, whose own refusal depends on how the first ruling went.
  if (ruledRolls.has(message.id) || message.flags[MODULE_ID][RULED_FLAG]) {
    return { completed: false, reason: "This Recall Knowledge roll was already sent for a ruling." };
  }
  if (!rolledFor(message, payload)) {
    return { completed: false, reason: "This Recall Knowledge roll was made for another question or creature." };
  }
  const matrix = recallKnowledgeDcMatrix(actor, target);
  if (!matrix.allowed) return { completed: false, reason: matrix.reason };
  const dieResult = recallKnowledgeDieResultFromMessage(message);
  if (!Number.isInteger(dieResult)) return { completed: false, reason: "Recall Knowledge d20 result is unavailable." };
  // Nothing is awaited since the check above, so two requests at once can't both get here. A GM who closes
  // the verdict has used the roll too: its action is spent, and trying again is a new roll.
  ruledRolls.add(message.id);
  const rows = recallKnowledgeRollRows(actor, dieResult, { target });
  setRecallKnowledgeChatDegreeColors(message, { rows, matrix, dieResult });
  // Setting: a roll an allowed check settles needs no GM verdict. A critical failure still does
  // (the GM writes the false information), and so does a roll no allowed check applies to.
  const autoOutcome = recallKnowledgeAutoOutcome(rows, matrix, dieResult);
  const failsAnyway = recallKnowledgeFailsNext(actor, target);
  const names = { actor: actor.name ?? "", target: target.name ?? "" };
  // The action is spent before the ruling, so a player who reloads can undo the step while the GM is still
  // deciding: the card goes and the action comes back. Then there is nothing to rule on, and a new roll
  // asks anew. Only the player's own deletion counts: a GM who clears the chat can still finish. The
  // answer goes out at the deletion, not when the verdict or the pause ends: that would tell them apart.
  // This GM's own connection dropping does the same (recall-knowledge-flow.js): after a short drop Foundry
  // does not reload, and a verdict still open would rule on a roll the player already has back.
  let verdict = null;
  let takenBack = false;
  let hook;
  let onDrop;
  const undone = new Promise((resolve) => {
    const takeBack = () => {
      takenBack = true;
      verdict?.close();
      resolve(null);
    };
    hook = globalThis.Hooks.on("deleteChatMessage", (deleted, _options, userId) => {
      if (deleted.id === message.id && userId === user.id) takeBack();
    });
    onDrop = () => { if (user.isGM !== true) takeBack(); };
    globalThis.game.socket?.on("disconnect", onDrop);
  });
  const decide = async () => {
    await message.setFlag(MODULE_ID, RULED_FLAG, true);
    if (failsAnyway) {
      globalThis.ui?.notifications?.info?.(t(
        "RecallKnowledge.FailsAfterCritical",
        "{actor} critically failed to recall {target} before, so this attempt fails whatever it rolled. The player sees an ordinary failure.",
        names,
      ));
      // Where the GM would have been asked, an instant answer would tell the player why they weren't.
      if (!autoOutcome && user.isGM !== true) await pause();
    }
    const settled = failsAnyway ? "failure" : autoOutcome;
    return settled ? { id: settled } : promptRecallKnowledgeOutcome({
      actor,
      target,
      question: payload.question,
      bonusQuestion: payload.bonusQuestion,
      rows,
      dieResult,
      matrix,
    }, {
      onRender: (dialog) => {
        verdict = dialog;
        if (takenBack) dialog.close();
      },
    });
  };
  const choice = await Promise.race([decide(), undone]).finally(() => {
    globalThis.Hooks.off("deleteChatMessage", hook);
    globalThis.game.socket?.off("disconnect", onDrop);
  });
  if (takenBack) {
    globalThis.ui?.notifications?.info?.(t(
      "RecallKnowledge.TakenBack",
      "{actor} took back the Recall Knowledge roll about {target}. There is nothing left to rule on.",
      names,
    ));
    return { completed: false, reason: "The Recall Knowledge roll was taken back." };
  }
  const outcome = normalizeRecallKnowledgeOutcome(choice?.id);
  if (!outcome) return { completed: false, reason: "GM did not select a Recall Knowledge outcome." };

  const adjudication = await adjudicateRecallKnowledgeRequest({
    ...payload,
    outcome,
    attempt: matrix.attempt,
    requesterId: user.id,
    auto: Boolean(autoOutcome),
  });
  if (!adjudication?.completed) {
    return { completed: false, reason: adjudication?.reason ?? "GM did not finish Recall Knowledge adjudication." };
  }
  return {
    status: "done",
    completed: true,
    dubiousKnowledge: adjudication.dubiousKnowledge === true,
  };
}

// The roller's client: what the GM's ruling revealed. Only a GM may put this on somebody's screen.
export async function showKnowledgeReveal(payload = {}, { user } = {}) {
  if (user?.isGM !== true || !payload.notice) return false;
  globalThis.ui?.notifications?.info?.(payload.notice);
  return true;
}
