/*!
 * SF2e Combater
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */
import { MODULE_ID, TOOLKIT_ID } from "../constants.js";
import { ownedActor } from "../foundry-data.js";
import { t } from "../i18n.js";
import { requestAidDc, requestApplyAidEffect } from "../queries.js";
import {
  AID_DC, aidCheckOptions, aidedCheckOptions, applyAidEffect, defaultAidedCheck, rollAid, setAllowedAid,
} from "../engine/execution/prepare-to-aid.js";

const escapeHtml = (value) => globalThis.foundry.utils.escapeHTML(String(value ?? ""));

function signed(value) {
  return value >= 0 ? `+${value}` : `−${Math.abs(value)}`;
}

// The player says how they help (a Strike when helping an attack, otherwise a skill, Lore or
// Perception) and which of the ally's checks they help with. The GM then sets the DC (see aidDc).
// A GM aiding sets all three here.
async function promptAid(actor, ally, { withDc = false } = {}) {
  const options = aidCheckOptions(actor);
  const aidedOptions = aidedCheckOptions(ally);
  const firstAided = defaultAidedCheck(options[0]?.slug, aidedOptions);
  const aidedHtml = aidedOptions.map((option) => `<option value="${escapeHtml(option.slug)}"${option.slug === firstAided ? " selected" : ""}>${escapeHtml(checkLabel(option))}</option>`).join("");
  const allyName = ally?.name;
  const optionHtml = (kind) => options.filter((option) => option.kind === kind)
    .map((option) => `<option value="${escapeHtml(option.slug)}">${escapeHtml(checkLabel(option))} (${signed(option.modifier)})</option>`).join("");
  const strikes = optionHtml("strike");
  const content = `<div class="combater-ready-form">
    <p class="combater-ready-rule">${escapeHtml(withDc
      ? t("TurnControls.AidRuleGm", "Roll the check that fits how they help, against the DC you set.")
      : t("TurnControls.AidRule", "Choose the check that fits how you help. The GM sets the DC."))}</p>
    <label class="sf-field"><span class="sf-label">${escapeHtml(t("TurnControls.AidCheck", "Check"))}</span><span class="sf-select"><select name="check">
      <optgroup label="${escapeHtml(t("TurnControls.AidSkills", "Skills"))}">${optionHtml("skill")}</optgroup>
      ${strikes ? `<optgroup label="${escapeHtml(t("TurnControls.AidAttacks", "Attacks"))}">${strikes}</optgroup>` : ""}
    </select><i class="fa-solid fa-chevron-down" inert></i></span></label>
    <label class="sf-field"><span class="sf-label">${escapeHtml(t("TurnControls.AidAided", "Helping with"))}</span><span class="sf-select"><select name="aided">${aidedHtml}</select><i class="fa-solid fa-chevron-down" inert></i></span></label>
    ${withDc ? dcFieldHtml() : ""}
  </div>`;
  const title = allyName
    ? t("TurnControls.AidTitleAlly", "Aid {ally}", { ally: allyName })
    : t("TurnControls.AidTitle", "Aid for {name}", { name: actor?.name ?? "" });
  const result = await globalThis.foundry.applications.api.DialogV2.prompt({
    classes: [MODULE_ID, TOOLKIT_ID, "sf-window", "sf2e-combater-delay-dialog", "sf2e-combater-ready-dialog", "themed", "theme-dark"],
    position: { width: 360, height: "auto" },
    window: { title, icon: "fa-solid fa-handshake-angle" },
    content,
    render: (_event, dialog) => {
      const form = (dialog.element ?? dialog).querySelector?.("form");
      const check = form?.elements?.check;
      const aided = form?.elements?.aided;
      if (!check || !aided) return;
      // Follows the chosen check until the player picks the aided check themselves.
      let touched = false;
      aided.addEventListener("change", () => { touched = true; });
      check.addEventListener("change", () => {
        if (!touched) aided.value = defaultAidedCheck(check.value, aidedOptions);
      });
    },
    ok: {
      label: t("TurnControls.AidRoll", "Roll Aid"),
      icon: "fa-solid fa-dice-d20",
      class: "sf-btn is-primary",
      callback: (_event, button) => ({
        check: button.form.elements.check.value, aided: button.form.elements.aided.value, dc: readDc(button),
      }),
    },
    rejectClose: false,
  });
  if (!result?.check) return null;
  const aided = aidedOptions.find((option) => option.slug === result.aided) ?? aidedOptions[0];
  return { ...result, aided };
}

function checkLabel(option) {
  if (!option?.gmRuling) return option?.label ?? "";
  return t("TurnControls.AidGmCall", "{check} (GM's call)", { check: option.label });
}

function dcFieldHtml() {
  return `<label class="sf-field"><span class="sf-label">${escapeHtml(t("TurnControls.AidDc", "DC"))}</span><input class="sf-input" type="number" name="dc" value="${AID_DC}" min="0" max="60" autofocus></label>`;
}

function readDc(button) {
  const value = Number(button?.form?.elements?.dc?.value);
  return Number.isFinite(value) ? value : AID_DC;
}

// GM: set the DC for the check a player chose. Resolves to { dc }, or { cancelled: true } when the
// GM refuses the help. Answers the "promptAidDc" query. The names come from the GM's own documents,
// so what the GM reads is what the answer allows (see setAllowedAid).
export async function promptAidDc({ originUuid, allyUuid = null, check, aided } = {}, { user } = {}) {
  const aider = await ownedActor(originUuid, user);
  const ally = aider && allyUuid ? await globalThis.fromUuid(allyUuid) : null;
  const option = aider ? aidCheckOptions(aider).find((entry) => entry.slug === check) : null;
  const aidedOption = aidedCheckOptions(ally).find((entry) => entry.slug === aided);
  if (!option || !aidedOption) return { cancelled: true };
  const names = { actor: aider.name, ally: ally?.name, aided: checkLabel(aidedOption), check: checkLabel(option) };
  const message = ally
    ? t("TurnControls.AidDcMessageAlly", "{actor} Aids {ally}'s {aided} with {check}.", names)
    : t("TurnControls.AidDcMessage", "{actor} Aids a {aided} with {check}.", names);
  const result = await globalThis.foundry.applications.api.DialogV2.wait({
    classes: [MODULE_ID, TOOLKIT_ID, "sf-window", "sf2e-combater-delay-dialog", "sf2e-combater-ready-dialog", "themed", "theme-dark"],
    position: { width: 340, height: "auto" },
    window: { title: t("TurnControls.AidDcTitle", "Aid DC"), icon: "fa-solid fa-handshake-angle" },
    content: `<div class="combater-ready-form"><p class="combater-ready-rule">${escapeHtml(message)}</p>${dcFieldHtml()}</div>`,
    buttons: [
      { action: "ok", label: t("TurnControls.AidSetDc", "Set DC"), icon: "fa-solid fa-check", class: "sf-btn is-primary", default: true, callback: (_event, button) => ({ dc: readDc(button) }) },
      { action: "cancel", label: t("TurnControls.AidRefuse", "Not allowed"), icon: "fa-solid fa-xmark", class: "sf-btn", callback: () => ({ cancelled: true }) },
    ],
    rejectClose: false,
  }).catch(() => null);
  const allowed = ally && Number.isFinite(result?.dc);
  // rollAid's DC: an empty field (0) means the usual one.
  setAllowedAid(aider, allowed ? { userId: user.id, allyUuid: ally.uuid, check, aided: aidedOption, dc: result.dc || AID_DC } : null);
  return result ?? { cancelled: true };
}

// The GM sets the DC. Without a connected GM the player rolls against the usual DC 15.
async function aidDc({ actor, ally, option, aided }) {
  const args = { originUuid: actor?.uuid, allyUuid: ally?.uuid ?? null, check: option.slug, aided: aided.slug };
  const notifications = globalThis.ui?.notifications;
  notifications?.info?.(t("Notify.AidWaitingDc", "Waiting for the GM to set the Aid DC."));
  const answer = await requestAidDc(args);
  if (answer?.cancelled) {
    notifications?.warn?.(t("Notify.AidRefused", "The GM didn't allow this Aid."));
    return null;
  }
  if (Number.isFinite(answer?.dc)) return answer.dc;
  // PF2e's metagame setting decides whether players see check DCs.
  notifications?.info?.(globalThis.game?.pf2e?.settings?.metagame?.dcs === false
    ? t("Notify.AidNoGmHidden", "No GM to set the DC; rolling against the usual DC.")
    : t("Notify.AidNoGm", "No GM to set the DC; rolling against DC {dc}.", { dc: AID_DC }));
  return AID_DC;
}

async function giveAidEffect(ally, { bonus, messageId }, originUuid, aided) {
  if (ally.isOwner) return applyAidEffect({ allyUuid: ally.uuid, bonus, originUuid, aided });
  return (await requestApplyAidEffect({ originUuid, messageId })) === true;
}

// Rolls Aid and puts PF2e's Effect: Aid, at the bonus the roll earned, on the ally. Resolves true
// once the check is rolled, false when the player backs out.
export async function performAid({ actor, ally = null, event = null }) {
  const options = aidCheckOptions(actor);
  if (!options.length) return false;
  const isGM = globalThis.game?.user?.isGM === true;
  const choice = await promptAid(actor, ally, { withDc: isGM });
  if (!choice) return false;
  const option = options.find((entry) => entry.slug === choice.check);
  const dc = isGM ? choice.dc : await aidDc({ actor, ally, option, aided: choice.aided });
  if (dc === null) return false;
  const result = await rollAid({ actor, check: choice.check, dc, event });
  if (!result) return false;
  const notifications = globalThis.ui?.notifications;
  if (!ally) {
    notifications?.info?.(t("Notify.AidNoAlly", "Target the ally you aided to give them the Aid effect."));
  } else if (result.bonus) {
    const applied = await giveAidEffect(ally, result, actor?.uuid ?? null, choice.aided);
    if (applied) notifications?.info?.(t("Notify.AidApplied", "{ally} gets {bonus} on their {aided} from Aid.", { ally: ally.name, bonus: signed(result.bonus), aided: choice.aided.label }));
    else notifications?.warn?.(t("Notify.AidNotApplied", "Could not give {ally} the Aid effect; an active GM is needed.", { ally: ally.name }));
  }
  return true;
}
