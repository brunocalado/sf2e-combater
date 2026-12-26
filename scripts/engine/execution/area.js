/*!
 * SF2e Combater
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */
import { MODULE_ID, UNSEEN_FLAG } from "../../constants.js";
import { isSelfCenteredAreaAction, isTargetCenteredAreaAction, requiresAreaMarkerForAction } from "../action/requirements.js";
import { areaRegionDistance, areaRegionType, createAreaRegionData, tokensInAreaMarker, tokensInAreaRegion } from "../area/region.js";
import { buildAreaTimerEffectData, buildAreaTimerFlag, parseSpellDuration } from "../area/duration.js";
import { contextActorDocument } from "../actor-context.js";
import { canvasTokenById, setTokenTargets, targetTokenId, tokenId } from "./targets.js";
import { t } from "../../i18n.js";

function numeric(value, fallback = null) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function point(value) {
  const x = numeric(value?.x);
  const y = numeric(value?.y);
  if (x === null || y === null) return null;
  const elevation = numeric(value?.elevation);
  return elevation === null ? { x, y } : { x, y, elevation };
}

function regionIdFromCreated(created) {
  const doc = Array.isArray(created) ? created[0] : created;
  return doc?.id ?? doc?._id ?? null;
}

export function areaMarkerFromStep(step, choices = {}) {
  return choices.areaMarker ?? step?.areaMarker ?? null;
}

function autoSelfCenteredAreaMarker(context, action) {
  if (!isSelfCenteredAreaAction(action)) return null;
  const center = point(context?.token?.center);
  if (!center) return null;
  const distance = numeric(action?.targetingProfile?.distance ?? action?.targetingProfile?.radius, 5) || 5;
  return {
    shape: "emanation",
    center,
    distance,
    width: numeric(action?.targetingProfile?.width, 5) || 5,
    rotation: 0,
    originTokenId: context?.token?.id ?? context?.token?.uuid ?? null,
    label: `Emanation ${distance} ft`,
  };
}

function autoTargetCenteredAreaMarker(target, action) {
  if (!isTargetCenteredAreaAction(action)) return null;
  const center = point(target?.token?.center);
  if (!center) return null;
  const distance = numeric(action?.targetingProfile?.distance ?? action?.targetingProfile?.radius, 5) || 5;
  return {
    shape: "emanation",
    center,
    distance,
    width: numeric(action?.targetingProfile?.width, 5) || 5,
    rotation: 0,
    originTokenId: target?.token?.id ?? target?.token?.uuid ?? null,
    label: `Emanation ${distance} ft`,
  };
}

export function executionAreaMarker({ context, action, step, choices = {}, target = null }) {
  return areaMarkerFromStep(step, choices)
    ?? autoSelfCenteredAreaMarker(context, action)
    ?? autoTargetCenteredAreaMarker(target, action);
}

export function needsAreaChoiceForExecution(step, action) {
  return requiresAreaMarkerForAction(action)
    && !areaMarkerFromStep(step)
    && !isSelfCenteredAreaAction(action)
    && !isTargetCenteredAreaAction(action);
}

export async function createAreaRegion({ context, action, marker, target = null }) {
  const data = createAreaRegionData({ context, action, marker });
  const scene = globalThis.canvas?.scene;
  const sceneId = scene?.id ?? scene?._id ?? null;

  const selfCentered = isSelfCenteredAreaAction(action);
  const targetCentered = isTargetCenteredAreaAction(action);
  if (areaRegionType(action, marker) === "emanation" && (selfCentered || targetCentered) && typeof globalThis.RegionDocument?.createTokenEmanation === "function") {
    const tokenDocument = selfCentered ? canvasTokenById(tokenId(context))?.document : target?.token?.document;
    if (tokenDocument) {
      const { shapes: _shapes, elevation: _elevation, ...regionDataWithoutGeometry } = data;
      const created = await globalThis.RegionDocument.createTokenEmanation(
        tokenDocument,
        areaRegionDistance(action, marker),
        regionDataWithoutGeometry,
      );
      if (created) return { data, regionId: regionIdFromCreated(created), sceneId };
    }
  }

  if (typeof scene?.createEmbeddedDocuments === "function") {
    const created = await scene.createEmbeddedDocuments("Region", [data]);
    return { data, regionId: regionIdFromCreated(created), sceneId };
  }
  if (typeof globalThis.canvas?.regions?.placeRegion === "function") {
    const placed = await globalThis.canvas.regions.placeRegion(data);
    return { data, regionId: regionIdFromCreated(placed), sceneId };
  }
  throw new Error(t("Exec.NoRegionApi", "Region creation API is not available."));
}

function spellDurationInfo(action) {
  const raw = action?.activityProfile?.duration ?? action?.item?.system?.duration?.value ?? "";
  const sustained = action?.activityProfile?.sustained === true
    || action?.item?.system?.duration?.sustained === true;
  return parseSpellDuration(raw, { sustained });
}

export async function createAreaTimer({ context, action, region }) {
  const duration = spellDurationInfo(action);
  if (!duration || !region?.regionId) return null;

  const worldTime = numeric(globalThis.game?.time?.worldTime);
  const combat = globalThis.game?.combat ?? null;
  const round = numeric(combat?.round);
  const initiative = numeric(combat?.combatant?.initiative);
  const actor = contextActorDocument(context, { allowActorFallback: true });

  let effectUuid = null;
  if (typeof actor?.createEmbeddedDocuments === "function") {
    try {
      const data = buildAreaTimerEffectData({
        action,
        regionId: region.regionId,
        sceneId: region.sceneId,
        duration,
        worldTime,
        initiative,
      });
      const created = await actor.createEmbeddedDocuments("Item", [data]);
      const effect = Array.isArray(created) ? created[0] : created;
      effectUuid = effect?.uuid ?? null;
    } catch (_error) {
      // Effect is visual badge only; region flag still drives cleanup.
    }
  }

  const flag = buildAreaTimerFlag({ duration, worldTime, round, effectUuid, casterActorUuid: actor?.uuid ?? null });
  const scene = (region.sceneId && globalThis.game?.scenes?.get?.(region.sceneId)) ?? globalThis.canvas?.scene ?? null;
  if (flag && typeof scene?.updateEmbeddedDocuments === "function") {
    try {
      await scene.updateEmbeddedDocuments("Region", [{ _id: region.regionId, [`flags.${MODULE_ID}.areaTimer`]: flag }]);
    } catch (_error) {
      // Non-fatal: region simply will not auto-expire.
    }
  }
  return { effectUuid };
}

export function areaTemplatePersists(action) {
  const profile = action?.activityProfile ?? {};
  // SF2e Area Fire is instantaneous; its card has its own template button.
  if (profile.areaFire === true) return false;
  const isSpell = profile.spell === true
    || /spell/.test(String(action?.source ?? "").toLowerCase());
  if (!isSpell) return true;
  return profile.sustained === true || profile.lastingDuration === true;
}

// A creature the area can matter to: not loot, a hazard, a corpse or a token the GM has hidden.
const isAreaCreature = (token) => token.document?.hidden !== true
  && token.actor?.isOfType?.("creature") === true
  && token.actor.isDead !== true;

const inSight = (token) => globalThis.game?.user?.isGM === true || token.visible === true;

// What the area targets, and an Auto-Fire's ammunition cost counts: only the tokens this user sees. A
// target or a round for a creature the player can't see would tell them it is there. The placed region
// says what is inside; the marker geometry is only a fallback.
export function areaTokens({ context, action, marker, region = null }) {
  const inside = (tokensInAreaRegion({ context, action, region }) ?? tokensInAreaMarker({ context, action, marker })).filter(inSight);
  if (action?.activityProfile?.areaFire !== true) return inside;
  // Area Fire and Auto-Fire hit each creature in the area except the shooter of a cone or line.
  const type = String(action?.targetingProfile?.type ?? "").toLowerCase();
  const own = type === "cone" || type === "line" ? tokenId(context) : null;
  return inside.filter((token) => (token.id ?? token.document?.id) !== own && isAreaCreature(token));
}

// By the rules the area affects the creatures this user can't see too, so the card tells the GM which
// (unseen-in-area.js). An area for enemies only is tested by side: the context has no unseen enemies.
function unseenInArea({ context, action, marker, region }) {
  const enemiesOnly = action?.targetingProfile?.enemiesOnly === true;
  const area = { context, action: enemiesOnly ? { ...action, targetingProfile: { ...action.targetingProfile, enemiesOnly: false } } : action };
  const own = canvasTokenById(tokenId(context));
  return (tokensInAreaRegion({ ...area, region }) ?? tokensInAreaMarker({ ...area, marker })).filter((token) =>
    !inSight(token)
    && isAreaCreature(token)
    && !(enemiesOnly && token.document.disposition === own?.document?.disposition));
}

// A flag, and not a whisper: this client's own whisper would show the player what it says.
export async function noteUnseenInArea(message, uuids) {
  if (!uuids?.length) return;
  await message?.setFlag?.(MODULE_ID, UNSEEN_FLAG, uuids)
    .catch((error) => console.error(`${MODULE_ID} | The card was not updated with the unseen creatures in the area`, error));
}

export async function prepareAreaExecution({ context, action, step, choices = {}, target = null, patch = {} }) {
  if (!requiresAreaMarkerForAction(action)) return { status: "ready", patch, regionOp: null, areaMarker: null, unseen: [] };

  const areaMarker = executionAreaMarker({ context, action, step, choices, target });
  if (!areaMarker) return { status: "needs-choice", choices: ["area"], patch };

  const nextPatch = { ...patch, areaMarker };
  let regionOp = null;
  let regionDocument = null;
  if (areaTemplatePersists(action)) {
    const region = await createAreaRegion({ context, action, marker: areaMarker, target });
    if (region?.regionId) {
      const scene = (region.sceneId && globalThis.game?.scenes?.get?.(region.sceneId)) ?? globalThis.canvas?.scene ?? null;
      regionDocument = scene?.regions?.get?.(region.regionId) ?? null;
      const timer = await createAreaTimer({ context, action, region });
      regionOp = {
        kind: "region",
        regionId: region.regionId,
        sceneId: region.sceneId ?? null,
        ...(timer?.effectUuid ? { effectUuid: timer.effectUuid } : {}),
      };
    }
  }

  // A creature's own emanation surrounds it but doesn't hit it ("all creatures adjacent to the
  // skink"), unless the area is meant for it or its allies.
  const ownToken = isSelfCenteredAreaAction(action)
    && action?.targetingProfile?.self !== true && action?.targetingProfile?.ally !== true
    ? tokenId(context)
    : null;
  const area = { context, action, marker: areaMarker, region: regionDocument };
  const insideTokens = areaTokens(area)
    .filter((token) => !ownToken || (token?.id ?? token?.document?.id) !== ownToken);
  // Always target exactly what the area covers, even nothing: creatures targeted earlier would
  // otherwise take the spell's damage and save.
  setTokenTargets(insideTokens);
  nextPatch.targetTokenIds = insideTokens.map((token) => targetTokenId(token)).filter(Boolean);

  return { status: "ready", patch: nextPatch, regionOp, areaMarker, unseen: unseenInArea(area).map((token) => token.document.uuid) };
}
