/*!
 * SF2e Combater
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */
import { t } from "../../i18n.js";
import { ammoRevertOp, ammoSnapshot, areaFireCost, spendRounds, spendsAreaAmmo, totalRounds } from "./ammo.js";
import { chatActionRevert } from "./chat-revert.js";
import { executionPatch } from "./results.js";
import { canvasTokenById, setTokenTargets, targetTokenId } from "./targets.js";
import { noteUnseenInArea } from "./area.js";
import { contextEnemies } from "../target-pool.js";
import { strikeVariantIndex } from "./strike.js";
import { AMMO_FLAG, MODULE_ID } from "../../constants.js";
import { systemFlags } from "../../system.js";
import { PRIMARY_TARGET_FLAG } from "../../rules/suppressing-fire.js";
import { areaFireExpend, autoFireRoundsPerCreature } from "../../readers/area-fire-reader.js";

const CARD_WAIT_MS = 8000;

// The system's identifier (weapon, weapon slug, attack) of each planned shot whose card isn't in chat yet.
// The plan spends for these, so ammo-card.js marks their cards as they are created.
export const plannedShots = new Set();

function center(token) {
  const point = token?.center ?? token?.object?.center;
  const x = Number(point?.x);
  const y = Number(point?.y);
  return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
}

const distance = (left, right) => (left && right ? Math.hypot(left.x - right.x, left.y - right.y) : Infinity);

// SF2e Primary Target: the creature in the area closest to the burst's center, or to the shooter for
// a cone or line. Only enemies: the soldier picks a foe, not an ally caught in the blast.
export function primaryTargetToken({ context, action, tokens, marker }) {
  const enemyIds = new Set(contextEnemies(context).flatMap((enemy) => [enemy?.id, enemy?.token?.id, enemy?.token?.uuid]).filter(Boolean).map(String));
  const enemies = tokens.filter((token) => [token?.id, token?.document?.id, token?.uuid, token?.document?.uuid]
    .filter(Boolean).some((id) => enemyIds.has(String(id))));
  if (!enemies.length) return null;
  const type = String(action?.targetingProfile?.type ?? "").toLowerCase();
  const anchor = type === "burst"
    ? (marker?.center ?? null)
    : (context?.token?.center ?? null);
  if (!anchor) return enemies[0];
  return enemies.toSorted((left, right) => distance(center(left), anchor) - distance(center(right), anchor))[0];
}

function strikeOutcome(message) {
  const outcome = String(systemFlags(message)?.context?.outcome ?? "");
  if (outcome === "success" || outcome === "criticalSuccess") return "hit";
  if (outcome === "failure" || outcome === "criticalFailure") return "miss";
  const degree = Number(message?.rolls?.[0]?.options?.degreeOfSuccess);
  return Number.isFinite(degree) ? (degree >= 2 ? "hit" : "miss") : null;
}

// The attack-roll card the Primary Target Strike just posted (SF2e's roll resolves to nothing).
function newAttackCard(before) {
  const messages = globalThis.game?.messages?.contents ?? [];
  return messages.slice(before).findLast((message) => systemFlags(message)?.context?.type === "attack-roll") ?? null;
}

// The system's area roll returns before its card exists, and other cards of this user can come in between
// (special ammunition posts one): wait for the one that names this weapon and this attack.
async function rollForCard(roll, { weaponId, type }) {
  const hooks = globalThis.Hooks;
  if (typeof hooks?.on !== "function" || typeof hooks?.off !== "function") return { nativeResult: await roll(), card: null };
  let card = null;
  let nativeResult = null;
  let timer = null;
  let arrived = null;
  const arrival = new Promise((resolve) => { arrived = resolve; });
  const hookId = hooks.on("createChatMessage", (message) => {
    const posted = systemFlags(message)?.context;
    if (card || message?.author?.id !== globalThis.game?.user?.id || posted?.type !== type
      || !String(posted?.identifier ?? "").startsWith(`${weaponId}.`)) return;
    card = message;
    arrived();
  });
  try {
    nativeResult = await roll();
    await Promise.race([arrival, new Promise((resolve) => { timer = setTimeout(resolve, CARD_WAIT_MS); })]);
    return { nativeResult, card };
  } catch (error) {
    // With its card in chat the attack was made: only a roll that posted nothing may be tried again.
    if (!card) throw error;
    console.error(`${MODULE_ID} | The ${type} roll failed after its card was posted`, error);
    return { nativeResult, card };
  } finally {
    clearTimeout(timer);
    hooks.off("createChatMessage", hookId);
  }
}

// What the shot costs with the ammunition loaded now. The step's label asks here too, so it can't differ
// from what is spent. `total` includes the Primary Target Strike's own rounds.
export function areaShotCost({ actor, weapon, type, creatures, hasPrimary }) {
  const strikeExpend = weapon.system.expend ?? 0;
  const cost = areaFireCost({
    type,
    expend: areaFireExpend(weapon, type, actor),
    strikeExpend,
    loaded: totalRounds(weapon),
    creatures,
    hasPrimary,
    perCreature: autoFireRoundsPerCreature(actor),
  });
  return { ...cost, total: cost.rounds + (cost.primary ? strikeExpend : 0) };
}

// SF2e Area Fire / Auto-Fire: the area is already placed and its creatures targeted (prepareAreaExecution).
// The system's own variant posts the attack card with the Reflex save, damage and template buttons.
export async function executeAreaFire({ context = null, actor = null, action, step = null, choices = {}, event = null, patch = {}, unseen = [] }) {
  const variant = action?.strike?.variants?.[0] ?? action?.variants?.[0] ?? null;
  if (typeof variant?.roll !== "function") {
    const error = t("Exec.NoAreaFireApi", "The system's Area Fire roll is not available.");
    return { status: "failed", patch: executionPatch(patch, "failed", { error }), error };
  }

  const notes = [];
  const areaTokens = (patch.targetTokenIds ?? []).map((id) => canvasTokenById(id)).filter(Boolean);
  // Primary Target: a free ranged Strike with the same weapon first. It doesn't add to the MAP.
  const primaryVariants = action?.activityProfile?.primaryTarget === true ? action?.primaryStrike?.variants ?? [] : [];
  const strikeVariant = primaryVariants[strikeVariantIndex(step, action, choices)] ?? primaryVariants[0];
  const primary = areaTokens.length && typeof strikeVariant?.roll === "function"
    ? primaryTargetToken({ context, action, tokens: areaTokens, marker: patch.areaMarker })
    : null;

  // Read by id each time: the weapon on the action is stale once a round is spent. None for a weapon held
  // inside another item: that shot spends nothing.
  const type = action?.strike?.type ?? action?.slug;
  const weaponId = action?.weaponItem?.id ?? action?.item?.id;
  const weapon = () => actor?.items?.get?.(weaponId) ?? null;
  const spends = spendsAreaAmmo(weapon());
  const start = spends ? ammoSnapshot(weapon()) : null;
  const costNow = (hasPrimary) => areaShotCost({ actor, weapon: weapon(), type, creatures: areaTokens.length, hasPrimary });

  if (primary && spends && type === "auto-fire" && !costNow(true).primary) {
    notes.push(t("Exec.PrimaryTargetSkipped", "Primary Target Strike skipped: the last rounds went to Auto-Fire."));
  } else if (primary) {
    setTokenTargets([primary]);
    const before = globalThis.game?.messages?.contents?.length ?? 0;
    // Area Fire's expend covers the free Strike. Auto-Fire's rounds don't: there the system spends the Strike's own.
    await strikeVariant.roll(spends && type === "area-fire" ? { event, consumeAmmo: false } : { event });
    const card = newAttackCard(before);
    // Marks the card so Suppressing Fire knows a hit turns this creature's success into a failure.
    if (card && typeof card.setFlag === "function") await card.setFlag(MODULE_ID, PRIMARY_TARGET_FLAG, true).catch(() => null);
    const outcome = card ? strikeOutcome(card) : null;
    const name = primary.name ?? primary.document?.name ?? "";
    notes.push(outcome === "hit"
      ? t("Exec.PrimaryTargetHit", "Primary Target {name} was hit: its success on the save counts as a failure.", { name })
      : outcome === "miss"
        ? t("Exec.PrimaryTargetMiss", "Primary Target {name} was missed.", { name })
        : t("Exec.PrimaryTargetRolled", "Primary Target Strike rolled against {name}.", { name }));
    setTokenTargets(areaTokens);
  }

  // Counted again: the Strike may not have rolled (its dialog closed, or its first loaded stack too low).
  const cost = spends ? costNow(false) : null;
  const beforeCard = spends ? ammoSnapshot(weapon()) : null;
  // Waited for with the spending off too: the step's undo deletes only the cards that exist when it returns.
  const shot = `${weaponId}.${action?.strike?.slug}.${type}`;
  plannedShots.add(shot);
  const { nativeResult, card: areaCard } = await rollForCard(() => variant.roll(spends ? { event, consumeAmmo: false } : { event }), { weaponId, type })
    .finally(() => plannedShots.delete(shot));
  // From here the attack is rolled: nothing below may leave the step free to run again.
  let ammoOp = null;
  // What the card says of the shot (ammo-card.js).
  const said = {};
  if (spends) {
    let updated = Boolean(areaCard);
    try {
      // Ammunition that changed while the card was made was spent by the system or another module: don't charge twice.
      if (areaCard && !ammoRevertOp(beforeCard, ammoSnapshot(weapon()))) {
        const due = Math.min(cost.rounds, totalRounds(weapon()));
        updated = await spendRounds(actor, weaponId, due) >= due;
      }
    } catch (error) {
      updated = false;
      console.error(`${MODULE_ID} | The ammunition of ${action?.name ?? type} could not be updated`, error);
    }
    ammoOp = ammoRevertOp(start, ammoSnapshot(weapon()));
    const rounds = ammoOp?.rounds ?? 0;
    if (rounds === 1) notes.push(t("Exec.RoundsSpentOne", "1 round spent."));
    else if (rounds > 1) notes.push(t("Exec.RoundsSpentMany", "{rounds} rounds spent.", { rounds }));
    if (rounds) said.rounds = rounds;
    if (cost.covered < areaTokens.length) said.covers = [cost.covered, areaTokens.length];
    if (cost.covered === 1 && areaTokens.length > 1) {
      notes.push(t("Exec.AmmoCoversOne", "Ammunition covers 1 of {creatures} creatures: only 1 rolls the save, and the GM chooses which.", { creatures: areaTokens.length }));
    } else if (cost.covered < areaTokens.length) {
      notes.push(t("Exec.AmmoCoversMany", "Ammunition covers {covered} of {creatures} creatures: only {covered} roll the save, and the GM chooses which.", { covered: cost.covered, creatures: areaTokens.length }));
    }
    if (!updated) {
      const warning = t("Exec.AmmoNotUpdated", "The ammunition could not be updated. Adjust it on the sheet.");
      notes.push(warning);
      globalThis.ui?.notifications?.warn?.(warning);
    }
  }
  await noteUnseenInArea(areaCard, unseen);
  if (areaCard && Object.keys(said).length) {
    await areaCard.setFlag(MODULE_ID, AMMO_FLAG, said)
      .catch((error) => console.error(`${MODULE_ID} | The card of ${action?.name ?? type} was not updated`, error));
  }
  if (action?.activityProfile?.suppressingFire === true && areaTokens.length) {
    notes.push(t("Exec.SuppressingFireReminder", "Suppressing Fire: enemies who fail the save become Suppressed until your next turn (applied when they roll)."));
  }
  const result = [
    t("Exec.AreaFirePosted", "{name} posted: targets roll basic Reflex saves from the card.", { name: action?.name ?? "" }),
    ...notes,
  ].join(" ");
  // The ammunition goes inside the envelope: attachRevertOp would drop the marker adoptStepChat needs to
  // add the step's cards.
  const revert = chatActionRevert(null, action);
  if (ammoOp) revert.ops.push(ammoOp);
  return {
    status: "done",
    patch: executionPatch({ ...patch, targetTokenIds: areaTokens.map((token) => targetTokenId(token)).filter(Boolean) }, "done", { result, revert }),
    nativeResult,
  };
}
