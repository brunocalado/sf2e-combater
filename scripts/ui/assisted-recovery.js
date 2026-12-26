/*!
 * SF2e Combater
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */
import { MODULE_ID, TOOLKIT_ID } from "../constants.js";
import { t } from "../i18n.js";
import { canReachGM, requestRecoveryDc } from "../queries.js";
import { ownedActor } from "../foundry-data.js";
import { RECOVERY_DC, RECOVERY_FLAG, fittingRecoveryDc, persistentDamages } from "../engine/execution/assisted-recovery.js";

const escapeHtml = (value) => globalThis.foundry.utils.escapeHTML(String(value ?? ""));

function dialogClasses() {
  return [MODULE_ID, TOOLKIT_ID, "sf-window", "sf2e-combater-delay-dialog", "sf2e-combater-ready-dialog", "themed", "theme-dark"];
}

// PF2e's metagame setting decides whether players see check DCs; the GM always does.
function dcsVisible() {
  return globalThis.game?.user?.isGM === true || globalThis.game?.pf2e?.settings?.metagame?.dcs !== false;
}

function damageOptionLabel(damage) {
  if (!dcsVisible()) return damage.label ?? "";
  return t("AssistedRecovery.DamageOption", "{damage} (DC {dc})", { damage: damage.label, dc: damage.dc ?? RECOVERY_DC });
}

// The helper says which persistent damage they help with (when there are several); how they help
// is said at the table. The DC is the damage's own; a GM helping also rules here: the help counts,
// is especially fitting (DC 10), or ends the damage outright.
async function promptRecoveryHelp(recovery, { asGm = false } = {}) {
  const damages = recovery?.damages ?? [];
  const options = damages.map((damage) => `<option value="${escapeHtml(damage.id)}"${damage.id === recovery.persistentId ? " selected" : ""}>${escapeHtml(damageOptionLabel(damage))}</option>`).join("");
  const rulings = [
    ["counts", t("AssistedRecovery.RulingCounts", "Counts: the damage's DC")],
    ["fitting", t("AssistedRecovery.RulingFitting", "Especially fitting help: DC {dc}, like dousing a fire with water", { dc: fittingRecoveryDc(RECOVERY_DC) })],
    ["ends", t("AssistedRecovery.RulingEnds", "Ends it outright, like jumping into a lake")],
  ].map(([value, label]) => `<option value="${value}">${escapeHtml(label)}</option>`).join("");
  const fitting = `<label class="sf-field"><span class="sf-label">${escapeHtml(t("AssistedRecovery.Ruling", "Your ruling"))}</span><span class="sf-select"><select name="ruling">${rulings}</select><i class="fa-solid fa-chevron-down" inert></i></span></label>`;
  const content = `<div class="combater-ready-form">
    <p class="combater-ready-rule">${escapeHtml(asGm
      ? t("AssistedRecovery.RuleGm", "{ally} gets an extra flat check against the persistent damage's DC to end it.", { ally: recovery?.allyName ?? "" })
      : t("AssistedRecovery.Rule", "{ally} gets an extra flat check against the persistent damage's DC to end it. Say how you help; the GM rules whether it counts.", { ally: recovery?.allyName ?? "" }))}</p>
    ${damages.length > 1
      ? `<label class="sf-field"><span class="sf-label">${escapeHtml(t("AssistedRecovery.Damage", "Persistent damage"))}</span><span class="sf-select"><select name="persistent">${options}</select><i class="fa-solid fa-chevron-down" inert></i></span></label>`
      : `<p class="sf-hint">${escapeHtml(damageOptionLabel(damages[0] ?? {}))}</p>`}
    ${asGm ? fitting : ""}
  </div>`;
  const result = await globalThis.foundry.applications.api.DialogV2.prompt({
    classes: dialogClasses(),
    position: { width: 380, height: "auto" },
    window: { title: t("AssistedRecovery.Title", "Assisted Recovery for {ally}", { ally: recovery?.allyName ?? "" }), icon: "fa-solid fa-fire-extinguisher" },
    content,
    ok: {
      label: asGm ? t("AssistedRecovery.Resolve", "Resolve") : t("AssistedRecovery.Roll", "Roll flat check"),
      icon: asGm ? "fa-solid fa-check" : "fa-solid fa-dice-d20",
      class: "sf-btn is-primary",
      callback: (_event, button) => ({
        persistentId: button.form.elements.persistent?.value ?? damages[0]?.id ?? null,
        ruling: button.form.elements.ruling?.value ?? "counts",
      }),
    },
    rejectClose: false,
  });
  return result?.persistentId ? result : null;
}

// GM side: the latest help the GM allowed each helper and hasn't been used yet, with who asked, for which
// damage, the DC (none when it ends outright) and what was already in the chat. It stays in the GM's
// memory because players can write anything on their own roll messages: whatever a request says, one
// ruling ends at most the one damage it was given for. A GM who reloads before the roll ends it by hand.
const allowedRecoveries = new Map();
const currentRound = () => globalThis.game.combat?.round ?? null;

// Actors on an unlinked token share a name; the token tells them apart.
const creatureName = (actor) => actor?.token?.name ?? actor?.name ?? "";

// GM: rule on a player's assisted recovery. Resolves to { dc } (the damage's own DC, or the fitting
// one), { autoEnd: true } when the help ends it outright, or { cancelled: true } when it doesn't
// count. Answers the "promptRecoveryDc" query. The names and the DC come from the GM's own documents,
// so what the GM reads is what the answer allows (see allowedRecoveries).
export async function promptRecoveryDc({ helperUuid, conditionUuid } = {}, { user } = {}) {
  const helper = await ownedActor(helperUuid, user);
  const ally = helper && conditionUuid ? (await globalThis.fromUuid(conditionUuid))?.actor : null;
  const damage = persistentDamages(ally).find((entry) => entry.uuid === conditionUuid);
  if (!damage) return { cancelled: true };
  const base = damage.dc;
  const fitting = fittingRecoveryDc(base);
  const message = t("AssistedRecovery.DcMessage", "{actor} helps {ally} recover from persistent {damage}.", { actor: creatureName(helper), ally: creatureName(ally), damage: damage.label });
  const buttons = [
    { action: "ok", label: t("AssistedRecovery.Counts", "Counts (DC {dc})", { dc: base }), icon: "fa-solid fa-check", class: "sf-btn", default: true, callback: () => ({ dc: base }) },
    ...(fitting < base ? [{ action: "fitting", label: t("AssistedRecovery.FittingButton", "Fitting help (DC {dc})", { dc: fitting }), icon: "fa-solid fa-droplet", class: "sf-btn", callback: () => ({ dc: fitting }) }] : []),
    { action: "ends", label: t("AssistedRecovery.EndsButton", "Ends it"), icon: "fa-solid fa-fire-extinguisher", class: "sf-btn", callback: () => ({ autoEnd: true }) },
    { action: "cancel", label: t("TurnControls.AidRefuse", "Not allowed"), icon: "fa-solid fa-xmark", class: "sf-btn", callback: () => ({ cancelled: true }) },
  ];
  const result = await globalThis.foundry.applications.api.DialogV2.wait({
    classes: [...dialogClasses(), "sf2e-combater-recovery-dialog"],
    position: { width: 660, height: "auto" },
    window: { title: t("AssistedRecovery.DcTitle", "Assisted Recovery"), icon: "fa-solid fa-fire-extinguisher" },
    content: `<div class="combater-ready-form"><p class="combater-ready-rule">${escapeHtml(message)}</p></div>`,
    buttons,
    rejectClose: false,
  }).catch(() => null);
  const ruling = result ?? { cancelled: true };
  if (ruling.cancelled) allowedRecoveries.delete(helper.uuid);
  else {
    allowedRecoveries.set(helper.uuid, {
      userId: user.id, conditionUuid, allyUuid: ally.uuid, dc: ruling.dc ?? null,
      round: currentRound(), before: new Set(globalThis.game.messages.keys()),
    });
  }
  return ruling;
}

// The helper's choices for an assisted recovery step: which damage, then the GM's ruling (or the
// damage's own DC when no GM is connected). Resolves to { persistentId, dc } or
// { persistentId, autoEnd: true }, or null when abandoned or when a connected GM never answered: without
// their ruling a successful roll couldn't end the damage. onWaiting(true/false) brackets the wait
// for the GM, so the step shows "Waiting for the GM" only then, not while the helper still chooses.
export async function chooseRecovery({ recovery, onWaiting = null }) {
  const isGM = globalThis.game?.user?.isGM === true;
  const help = await promptRecoveryHelp(recovery, { asGm: isGM });
  if (!help) return null;
  const damage = recovery.damages.find((entry) => entry.id === help.persistentId);
  const base = Number(damage?.dc) || RECOVERY_DC;
  if (isGM) {
    if (help.ruling === "ends") return { persistentId: help.persistentId, autoEnd: true };
    return { persistentId: help.persistentId, dc: help.ruling === "fitting" ? fittingRecoveryDc(base) : base };
  }
  const notifications = globalThis.ui?.notifications;
  notifications?.info?.(t("Notify.RecoveryWaitingDc", "Waiting for the GM to rule on your help."));
  // Read before asking: a GM who disconnects while the prompt is open still counts as reachable.
  const reachable = canReachGM();
  await onWaiting?.(true);
  let answer;
  try {
    answer = await requestRecoveryDc({ helperUuid: recovery.helperUuid, conditionUuid: damage?.uuid });
  } finally {
    await onWaiting?.(false);
  }
  if (answer?.cancelled) {
    notifications?.warn?.(t("Notify.RecoveryRefused", "The GM didn't allow this help."));
    return null;
  }
  if (answer?.autoEnd === true) return { persistentId: help.persistentId, autoEnd: true };
  if (Number.isFinite(answer?.dc)) return { persistentId: help.persistentId, dc: answer.dc };
  if (reachable) {
    notifications?.warn?.(t("Notify.RecoveryUnanswered", "The GM didn't answer. Nothing was rolled."));
    return null;
  }
  notifications?.info?.(dcsVisible()
    ? t("Notify.RecoveryNoGm", "No GM to rule on it; rolling against DC {dc}.", { dc: base })
    : t("Notify.RecoveryNoGmHidden", "No GM to rule on it; rolling against the damage's own DC."));
  return { persistentId: help.persistentId, dc: base };
}

// The flat check the sender rolled for the ally since the ruling, compared with the GM's own DC.
function isRecoverySuccess(message, user, { allyUuid, dc, before }) {
  return message?.author?.id === user.id && !before.has(message.id)
    && message.flags?.[MODULE_ID]?.[RECOVERY_FLAG]?.actorUuid === allyUuid
    && message.rolls?.[0]?.total >= dc;
}

// GM: end persistent damage after a player's assisted recovery, answering the "endPersistentDamage"
// query. Only the damage the GM ruled on for this helper, this round and once: outright when that was
// the ruling, otherwise after a successful flat check. Whether the two share an encounter isn't asked: this
// also runs outside one, and the system keeps familiars and companions off the tracker.
export async function endPersistentDamageRequest({ conditionUuid, helperUuid, messageId } = {}, { user } = {}) {
  if (globalThis.game?.user?.isGM !== true) return false;
  const helper = await ownedActor(helperUuid, user);
  const allowed = helper ? allowedRecoveries.get(helper.uuid) : null;
  if (!allowed || allowed.userId !== user.id || allowed.conditionUuid !== conditionUuid || allowed.round !== currentRound()) return false;
  if (allowed.dc !== null && !isRecoverySuccess(globalThis.game.messages.get(messageId), user, allowed)) return false;
  // Used up before anything is awaited, so a second request can't slip in.
  allowedRecoveries.delete(helper.uuid);
  const condition = await globalThis.fromUuid(conditionUuid);
  if (!condition) return false;
  await condition.delete();
  return true;
}
