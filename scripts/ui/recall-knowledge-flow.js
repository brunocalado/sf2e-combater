/*!
 * SF2e Combater
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */
import { rollRecallKnowledge } from "../engine/execution/recall-knowledge.js";
import { recallKnowledgeAttemptState } from "../rules/recall-knowledge.js";
import { requestRecallKnowledgeResolution } from "../queries.js";
import { t } from "../i18n.js";
import { promptRecallKnowledgeQuestion, resolveRecallKnowledgeRequest } from "./recall-knowledge.js";

// Recall Knowledge from the roller's side, shared by the panel's step and api.turn.recall: the
// question and the secret roll first, the GM's ruling apart, so a caller may go on before it comes.

function notify(level, text) {
  globalThis.ui?.notifications?.[level]?.(text);
}

export function recallKnowledgeBlockedText() {
  return t(
    "RecallKnowledge.Blocked",
    "A failed Recall Knowledge check prevents further attempts against this creature.",
  );
}

function gmUnavailableText() {
  return t("RecallKnowledge.GMUnavailable", "Recall Knowledge requires an active GM.");
}

// Asks and rolls. Returns the roll's result (which may have failed) with the payload the GM rules on,
// or null when nothing was rolled: blocked, no GM, or the question was closed.
export async function startRecallKnowledge({ actor, token, targetName = "", beforeRoll = null } = {}) {
  const targetActor = token?.actor ?? token?.document?.actor ?? null;
  const attemptState = recallKnowledgeAttemptState(actor, targetActor);
  if (attemptState.blocked) {
    notify("warn", recallKnowledgeBlockedText());
    return null;
  }
  if (globalThis.game?.user?.isGM !== true && !globalThis.game?.users?.activeGM) {
    notify("warn", gmUnavailableText());
    return null;
  }
  const question = await promptRecallKnowledgeQuestion({
    targetName,
    targetActor,
    rollerActor: actor,
    attempt: (Number(attemptState.attempts) || 0) + 1,
  });
  if (!question) return null;
  beforeRoll?.();
  const rollResult = await rollRecallKnowledge({ actor, target: token, question: question.id, bonusQuestion: question.bonus });
  return {
    rollResult,
    payload: {
      actorUuid: actor?.uuid ?? null,
      actorName: actor?.name ?? "",
      targetActorUuid: targetActor?.uuid ?? null,
      targetTokenUuid: token?.document?.uuid ?? token?.uuid ?? null,
      targetName: targetActor?.name ?? targetName,
      question: question.id ?? "",
      ...(question.bonus ? { bonusQuestion: question.bonus } : {}),
      messageId: rollResult.messageId,
    },
  };
}

// The rolls this client waits on a ruling for, by who rolled and about what.
const awaitingRuling = new Set();
const rulingKey = (actorUuid, targetActorUuid) => `${actorUuid}|${targetActorUuid}`;

export function recallKnowledgeAwaitsRuling(actorUuid, targetActorUuid) {
  return awaitingRuling.has(rulingKey(actorUuid, targetActorUuid));
}

export function recallKnowledgeWaitingText() {
  return t("RecallKnowledge.WaitingGM", "Roll sent. Waiting for the GM to adjudicate Recall Knowledge.");
}

// The attempts the GM has ruled on. A GM who rules on a failure or a critical failure is then done or
// writing Intel, so a count that went up means the verdict was given before they dropped out.
function ruledAttempts({ actorUuid, targetActorUuid }) {
  const [actor, target] = [actorUuid, targetActorUuid].map((uuid) => globalThis.fromUuidSync?.(uuid) ?? null);
  return actor && target ? Number(recallKnowledgeAttemptState(actor, target).attempts) || 0 : 0;
}

// The GM's ruling on a posted roll, with its notices. `onWaiting(on)` brackets a player's wait for it.
// `onGMLeft()` takes the roll and its action back when the GM drops out before the verdict, and resolves
// true if it could: no rule spends an action for a lost connection, and nobody saw the secret roll. A GM
// who closes the verdict has answered, so that roll stands.
// True once the GM has ruled.
export async function awaitRecallKnowledgeRuling(payload, { onWaiting = async () => {}, onGMLeft = async () => false } = {}) {
  if (!payload.actorUuid || !payload.targetActorUuid) {
    notify("warn", t("RecallKnowledge.DocumentsUnavailable", "Recall Knowledge actor or target is unavailable."));
    return false;
  }
  let result;
  const attempts = ruledAttempts(payload);
  const isGM = globalThis.game?.user?.isGM === true;
  if (isGM) {
    result = await resolveRecallKnowledgeRequest(payload, { user: globalThis.game.user });
  } else {
    notify("info", recallKnowledgeWaitingText());
    const key = rulingKey(payload.actorUuid, payload.targetActorUuid);
    awaitingRuling.add(key);
    try {
      await onWaiting(true);
      result = await requestRecallKnowledgeResolution(payload);
    } finally {
      awaitingRuling.delete(key);
      await onWaiting(false);
    }
  }
  if (result?.disconnected && ruledAttempts(payload) === attempts && await onGMLeft()) {
    notify("warn", t(
      "RecallKnowledge.GMLeft",
      "The GM disconnected before ruling on your Recall Knowledge. The roll was taken back and no action is spent on it: try again when the GM is back.",
    ));
    return false;
  }
  if (!result?.completed) {
    // One line whatever kept the GM from ruling, for the same reason as below.
    notify("warn", t(
      "RecallKnowledge.GMDidNotRule",
      "The GM did not rule on your Recall Knowledge. The roll stands and an action spent on it stays spent; the GM can give it back in the action tracker.",
    ));
    return false;
  }
  // The same line for every outcome: a count of revealed facts would tell a player how the secret
  // check went.
  if (!isGM) notify("info", t("RecallKnowledge.GMRuled", "The GM has ruled on your Recall Knowledge."));
  return true;
}
