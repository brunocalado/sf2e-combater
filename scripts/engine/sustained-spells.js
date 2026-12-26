/*!
 * SF2e Combater
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */
import { readSpellActions } from "../readers/spell-reader.js";
import { readDraftPlan, readSharedDraftPlan, shouldDisplaySharedDraft } from "../state/draft-plans.js";
import { collectionValues, systemValue } from "../foundry-data.js";
import { MODULE_ID, SUMMONS_ID, TOOLKIT_ID } from "../constants.js";
import { t } from "../i18n.js";
import { slugify as normalizeSlug } from "./action/text.js";
import { contextActorDocument } from "./actor-context.js";

function displayName(value) {
  return String(value ?? "")
    .replace(/^(?:spell\s*)?effect:\s*/i, "")
    .trim();
}

function spellKey(action) {
  return normalizeSlug(action?.slug ?? action?.item?.slug ?? action?.item?.system?.slug ?? action?.name);
}

function spellName(action) {
  return action?.name ?? action?.item?.name ?? action?.slug ?? "Sustained spell";
}

function spellIdentityValues(action) {
  return [
    action?.id,
    action?.uuid,
    action?.sourceId,
    action?.slug,
    action?.item?.id,
    action?.item?._id,
    action?.item?.uuid,
    action?.item?.sourceId,
    action?.item?.system?.slug,
    action?.item?.slug,
    action?.item?.name,
    action?.name,
  ].filter(Boolean).map((value) => String(value).toLowerCase());
}

function documentFlag(document, scope, key) {
  return document?.getFlag?.(scope, key)
    ?? document?.flags?.[scope]?.[key]
    ?? null;
}

function effectDocuments(actor) {
  const typedEffects = collectionValues(actor?.itemTypes?.effect);
  const typedIds = new Set(typedEffects.map((effect) => effect?.id ?? effect?._id).filter(Boolean));
  const fallbackEffects = collectionValues(actor?.items)
    .filter((item) => item?.type === "effect")
    .filter((item) => !typedIds.has(item?.id ?? item?._id));
  const activeEffects = collectionValues(actor?.effects)
    .filter((effect) => !typedIds.has(effect?.id ?? effect?._id));
  return [
    ...typedEffects.map((effect) => ({ documentType: "Item", effect })),
    ...fallbackEffects.map((effect) => ({ documentType: "Item", effect })),
    ...activeEffects.map((effect) => ({ documentType: "ActiveEffect", effect })),
  ];
}

function effectSummary(entry) {
  const effect = entry?.effect ?? entry;
  const trackedSpell = documentFlag(effect, MODULE_ID, "sustainedSpell")
    ?? documentFlag(effect, MODULE_ID, "sustainedSpell")
    ?? null;
  const sourceId = trackedSpell?.spellUuid
    ?? effect?.sourceId
    ?? systemValue(effect?.system?.source)
    ?? effect?.system?.source?.id
    ?? effect?.origin
    ?? effect?.flags?.core?.sourceId
    ?? null;
  const rawSlug = effect?.slug ?? effect?.system?.slug?.value ?? effect?.system?.slug ?? effect?.name;
  return {
    id: effect?.id ?? effect?._id ?? null,
    uuid: effect?.uuid ?? null,
    name: effect?.name ?? effect?.label ?? "Sustained spell effect",
    slug: normalizeSlug(rawSlug),
    sourceId,
    documentType: entry?.documentType ?? (effect?.documentName === "ActiveEffect" ? "ActiveEffect" : "Item"),
  };
}

function isSustainedSpellAction(action) {
  return action?.activityProfile?.spell === true && action?.activityProfile?.sustained === true;
}

// A plan step names its action by key ("spell-<item id>-r3"); only a step already resolved for the
// panel carries the action itself.
function stepSustainedAction(step, actions) {
  if (step?.action) return isSustainedSpellAction(step.action) ? step.action : null;
  const key = String(step?.actionKey ?? "");
  return actions.find((action) => {
    const itemId = action?.item?.id ?? action?.item?._id;
    return isSustainedSpellAction(action) && itemId && key.includes(itemId);
  }) ?? null;
}

function effectMatchesSpell(effect, action) {
  const key = spellKey(action);
  if (!key) return false;
  const effectSlug = normalizeSlug(effect.slug);
  const effectName = normalizeSlug(displayName(effect.name));
  if (effectSlug.includes(key) || effectName === key) return true;

  const source = String(effect.sourceId ?? "").toLowerCase();
  return spellIdentityValues(action).some((identity) => {
    const normalizedIdentity = normalizeSlug(identity);
    return source.includes(identity) || (normalizedIdentity && source.includes(normalizedIdentity));
  });
}

function templateMatchesSpell(document, action) {
  const originUuid = documentFlag(document, MODULE_ID, "originUuid")
    ?? documentFlag(document, MODULE_ID, "originUuid")
    ?? document?.origin
    ?? null;
  const origin = String(originUuid ?? "").toLowerCase();
  if (!origin) return false;
  return spellIdentityValues(action).some((identity) => {
    const normalizedIdentity = normalizeSlug(identity);
    return origin.includes(identity) || (normalizedIdentity && origin.includes(normalizedIdentity));
  });
}

function sceneEntries() {
  const scenes = collectionValues(globalThis.game?.scenes);
  const activeScene = globalThis.canvas?.scene;
  if (activeScene && !scenes.some((scene) => scene?.id === activeScene.id)) scenes.push(activeScene);
  return scenes;
}

function sceneDocumentEntries(scene, collectionName, embeddedName) {
  const collection = scene?.[collectionName]
    ?? scene?.getEmbeddedCollection?.(embeddedName)
    ?? null;
  return collectionValues(collection);
}

function sceneTemplateRefsForSpell(action) {
  const refs = [];
  for (const scene of sceneEntries()) {
    const sceneId = scene?.id ?? scene?._id ?? null;
    // Area templates are Regions.
    for (const region of sceneDocumentEntries(scene, "regions", "Region")) {
      const regionId = region?.id ?? region?._id ?? null;
      if (!regionId || !templateMatchesSpell(region, action)) continue;
      refs.push({ kind: "region", regionId, ...(sceneId ? { sceneId } : {}) });
    }
  }
  return refs;
}

function dedupeTemplateRefs(refs) {
  const seen = new Set();
  return refs.filter((ref) => {
    const id = ref.regionId;
    const key = `${ref.kind}:${ref.sceneId ?? ""}:${id ?? ""}`;
    if (!id || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function templateRefsForSpell(draft, action, actions) {
  const key = spellKey(action);
  const refs = [];
  for (const step of Array.isArray(draft?.steps) ? draft.steps : []) {
    const stepAction = stepSustainedAction(step, actions);
    if (!stepAction || spellKey(stepAction) !== key) continue;
    for (const op of step?.execution?.revert?.ops ?? []) {
      if (op?.kind !== "region" || !op.regionId) continue;
      refs.push({ kind: "region", regionId: op.regionId, ...(op.sceneId ? { sceneId: op.sceneId } : {}) });
    }
  }
  return dedupeTemplateRefs([...refs, ...sceneTemplateRefsForSpell(action)]);
}

function sustainStateForDraft(draft) {
  const planned = new Set();
  const sustained = new Set();
  for (const step of Array.isArray(draft?.steps) ? draft.steps : []) {
    const slug = normalizeSlug(step?.action?.slug ?? step?.actionKey);
    if (slug !== "sustain-a-spell") continue;
    const id = normalizeSlug(step?.sustainedSpell?.id);
    if (!id) continue;
    planned.add(id);
    if (step?.execution?.status === "done") sustained.add(id);
  }
  return { planned, sustained };
}

// Keys of sustained spells that were cast during the draft being read. A spell cast this turn
// cannot be sustained until the caster's NEXT turn, so it must be excluded from end-of-turn
// cleanup — otherwise we'd nag the caster to drop a spell the same turn they cast it.
function castThisTurnSpellKeys(draft, actions) {
  const keys = new Set();
  for (const step of Array.isArray(draft?.steps) ? draft.steps : []) {
    const action = stepSustainedAction(step, actions);
    const key = action ? spellKey(action) : "";
    if (key) keys.add(key);
  }
  return keys;
}

// SF2e Summons ends its creatures itself at the end of the summoner's turn, so each of its effects is an
// entry of its own that is renewed through that module and never cleaned up from here. It says which ones
// already outlast this turn, however they were sustained. On another creature's turn the plan is for the
// summoner's next one, when all of them need it again.
function summonEntries(context, actor, summons, effects, { planned, sustained }) {
  const ownTurn = context?.actionTracker?.forecast !== true;
  return summons.filter((summon) => summon.sustained).flatMap((summon) => {
    const effect = effects.find((candidate) => candidate.uuid === summon.effect);
    if (!effect) return [];
    const id = normalizeSlug(`summon-${effect.id}`);
    return [{
      id,
      name: effect.name,
      spellSlug: id,
      spellUuid: effect.uuid,
      summonEffect: effect.uuid,
      img: actor.items?.get?.(effect.id)?.img ?? null,
      effectIds: [effect.id],
      effects: [effect],
      templateRefs: [],
      planned: planned.has(id),
      sustained: ownTurn ? summon.renewed : sustained.has(id),
    }];
  });
}

export function readSustainedSpellEntries(context, actions = readSpellActions(context), draft = readDraftPlan(context)) {
  const actor = contextActorDocument(context, { allowActorFallback: true });
  if (!actor) return [];
  const summons = globalThis.game?.modules?.get?.(SUMMONS_ID)?.api?.list?.(actor) ?? [];
  const summonUuids = new Set(summons.map((summon) => summon.effect));
  const allEffects = effectDocuments(actor).map(effectSummary).filter((effect) => effect.id);
  const effects = allEffects.filter((effect) => !summonUuids.has(effect.uuid));
  const { planned, sustained } = sustainStateForDraft(draft);
  const entries = summonEntries(context, actor, summons, allEffects, { planned, sustained });

  for (const action of actions.filter(isSustainedSpellAction)) {
    const id = spellKey(action);
    if (!id || entries.some((entry) => entry.id === id)) continue;
    const matchingEffects = effects.filter((effect) => effectMatchesSpell(effect, action));
    const templateRefs = templateRefsForSpell(draft, action, actions);
    if (!matchingEffects.length && !templateRefs.length) continue;
    entries.push({
      id,
      name: spellName(action),
      spellSlug: id,
      spellUuid: action?.item?.uuid ?? action?.uuid ?? null,
      img: action?.item?.img ?? action?.img ?? null,
      effectIds: matchingEffects.map((effect) => effect.id),
      effects: matchingEffects,
      templateRefs,
      planned: planned.has(id),
      sustained: sustained.has(id),
    });
  }

  return entries.toSorted((left, right) => left.name.localeCompare(right.name));
}

export function unsustainedSpellCleanupEntries(context, actions = readSpellActions(context), draft = readDraftPlan(context)) {
  const castThisTurn = castThisTurnSpellKeys(draft, actions);
  return readSustainedSpellEntries(context, actions, draft)
    .filter((entry) => !entry.sustained && !entry.summonEffect)
    .filter((entry) => !castThisTurn.has(entry.id));
}

// True only when an embedded document is positively confirmed gone from its collection.
// Returns false when we cannot check, so a real deletion is still attempted.
function confirmedRemoved(collection, id) {
  return Boolean(collection?.get) && id != null && !collection.get(id);
}

async function deleteActorEffects(actor, entry, warnings) {
  if (typeof actor?.deleteEmbeddedDocuments !== "function") return;
  const grouped = new Map();
  for (const effect of entry.effects ?? []) {
    if (!effect.id) continue;
    const type = effect.documentType === "ActiveEffect" ? "ActiveEffect" : "Item";
    if (!grouped.has(type)) grouped.set(type, []);
    grouped.get(type).push(effect.id);
  }

  for (const [type, ids] of grouped) {
    // Skip ids confirmed gone (another cleanup path may have removed them already).
    const collection = type === "ActiveEffect" ? actor.effects : actor.items;
    const existing = collection?.get ? ids.filter((id) => collection.get(id)) : ids;
    if (!existing.length) continue;
    try {
      await actor.deleteEmbeddedDocuments(type, existing);
    } catch (_error) {
      warnings.push(t("Sustain.CouldNotRemoveEffect", "Could not remove {name} effect.", { name: entry.name }));
    }
  }
}

async function deleteTemplates(entry, warnings) {
  for (const ref of entry.templateRefs ?? []) {
    try {
      const scene = globalThis.game?.scenes?.get?.(ref.sceneId) ?? globalThis.canvas?.scene;
      if (typeof scene?.deleteEmbeddedDocuments !== "function") continue;
      // Idempotent: delete unless the target is confirmed already gone.
      if (!confirmedRemoved(scene.regions, ref.regionId)) {
        await scene.deleteEmbeddedDocuments("Region", [ref.regionId]);
      }
    } catch (_error) {
      warnings.push(t("Sustain.CouldNotRemoveTemplate", "Could not remove {name} template.", { name: entry.name }));
    }
  }
}

export async function removeSustainedSpellEntries(context, entries) {
  const actor = contextActorDocument(context, { allowActorFallback: true });
  const warnings = [];
  for (const entry of entries ?? []) {
    // Templates first: the GM's client deletes the template of a timer effect that goes (main.js).
    await deleteTemplates(entry, warnings);
    await deleteActorEffects(actor, entry, warnings);
  }
  return { removed: entries?.length ?? 0, warnings };
}

function escapeHtml(value) {
  return globalThis.foundry?.utils?.escapeHTML
    ? globalThis.foundry.utils.escapeHTML(String(value ?? ""))
    : String(value ?? "").replace(/[&<>"']/g, (char) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      "\"": "&quot;",
      "'": "&#39;",
    }[char]));
}

function canCleanup(context) {
  const actor = contextActorDocument(context, { allowActorFallback: true });
  if (!actor) return false;
  if (globalThis.game?.user?.isGM === true || actor.isOwner === true) return true;
  return typeof actor.testUserPermission === "function"
    && actor.testUserPermission(globalThis.game?.user, globalThis.CONST?.DOCUMENT_OWNERSHIP_LEVELS?.OWNER ?? 3);
}

async function confirmCleanup(entries) {
  const names = entries.map((entry) => `<li>${escapeHtml(entry.name)}</li>`).join("");
  const suffix = entries.some((entry) => entry.templateRefs?.length) ? t("Sustain.CleanupSuffix", " Effects and templates will be removed.") : "";
  const content = `<p>${escapeHtml(t("Sustain.CleanupPrompt", "Remove unsustained spells?"))}</p><ul>${names}</ul>${suffix ? `<p>${escapeHtml(suffix)}</p>` : ""}`;
  const dialog = globalThis.foundry?.applications?.api?.DialogV2;
  if (typeof dialog?.wait === "function") {
    const choice = await dialog.wait({
      classes: [MODULE_ID, TOOLKIT_ID, "sf-window", "themed", "theme-dark"],
      position: { width: 400, height: "auto" },
      window: { title: t("Sustain.CleanupTitle", "Unsustained spells") },
      content,
      buttons: [
        { action: "remove", label: t("Sustain.CleanupRemove", "Remove unsustained"), class: "sf-btn is-primary" },
        { action: "keep", label: t("Sustain.CleanupKeep", "Keep all"), class: "sf-btn" },
      ],
      rejectClose: false,
    }).catch(() => "keep");
    return choice === "remove";
  }
  const confirm = globalThis.window?.confirm;
  return typeof confirm === "function"
    ? confirm(t("Sustain.CleanupConfirmList", "Remove unsustained spells: {names}?", { names: entries.map((entry) => entry.name).join(", ") }))
    : false;
}

// The plan the ended turn was played from. On the GM's client a player's cast and Sustain steps are
// only in the plan that player shared.
function playedDraftPlan(context) {
  const local = readDraftPlan(context);
  const shared = readSharedDraftPlan(context);
  return shouldDisplaySharedDraft(local, shared) ? shared : local;
}

export async function promptUnsustainedSpellCleanup(context, actions = readSpellActions(context), draft = playedDraftPlan(context)) {
  if (!canCleanup(context)) return { status: "skipped", reason: "permission" };
  const entries = unsustainedSpellCleanupEntries(context, actions, draft);
  if (!entries.length) return { status: "empty" };
  if (!await confirmCleanup(entries)) return { status: "kept", entries };
  const result = await removeSustainedSpellEntries(context, entries);
  for (const warning of result.warnings ?? []) globalThis.ui?.notifications?.warn?.(warning);
  return { status: "removed", entries, ...result };
}
