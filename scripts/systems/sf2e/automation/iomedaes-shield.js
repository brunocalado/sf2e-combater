/*!
 * SF2e Combater
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */
// Based on sf2e-anachronism-automation by TactiCool-HUN (MIT).
// Iomedae's Shield: the caster and up to five allies each get a Force Field that regenerates on the
// caster's turn (the regen itself lives in force-field.js), then a one-hour immunity effect.
import { MODULE_ID } from "../../../constants.js";
import { ownedActor } from "../../../foundry-data.js";
import { t } from "../../../i18n.js";
import { requestApplySf2eEffect } from "../../../queries.js";
import { anachronismActive, delegateToUpstream } from "./coexistence.js";

export const IOMEDAES_SHIELD_SLUG = "iomedaes-shield";
export const IMMUNITY_SLUG = "iomedaes-shield-immunity";
const MAX_ALLIES = 5;

export function shieldStats(level) {
  const value = Number(level) || 0;
  if (value >= 16) return { hp: 37, regen: 7 };
  if (value >= 10) return { hp: 26, regen: 5 };
  return { hp: 14, regen: 2 };
}

export function shieldEffectData(caster, { hp, regen }) {
  return {
    name: t("Sf2e.Shield.EffectName", "Effect: Iomedae's Shield"),
    type: "effect",
    img: "icons/magic/defensive/armor-green-hex.webp",
    system: {
      slug: "effect-force-field",
      context: { origin: { actor: caster.uuid } },
      tokenIcon: { show: true },
      duration: { unit: "minutes", value: 1, expiry: "turn-start" },
      badge: { type: "counter", value: hp },
      description: {
        value: t("Sf2e.Shield.EffectDescription", "Granted by Iomedae's Shield. A force field that regenerates on its creator's turn. It does not protect against critical hits."),
      },
    },
    flags: { [MODULE_ID]: { iomedaesShield: { regen, max: hp } } },
  };
}

export function shieldImmunityData() {
  return {
    name: t("Sf2e.Shield.ImmunityName", "Iomedae's Shield Immunity"),
    type: "effect",
    img: "icons/svg/shield.svg",
    system: {
      slug: IMMUNITY_SLUG,
      tokenIcon: { show: false },
      duration: { unit: "hours", value: 1, expiry: "turn-start" },
      description: { value: t("Sf2e.Shield.ImmunityDescription", "Recently protected by Iomedae's Shield. Immune to it for 1 hour.") },
    },
  };
}

// Both effects go on in one creation, so nobody ends up with one of them alone.
function shieldEffects(caster) {
  return [shieldImmunityData(), shieldEffectData(caster, shieldStats(caster.level ?? caster.system?.details?.level?.value))];
}

const hasImmunity = (actor) => [...(actor?.items ?? [])].some((item) => item.type === "effect" && item.slug === IMMUNITY_SLUG);

// Recipients whose effects are still being created: a request arriving meanwhile can't see the
// immunity yet.
const shielding = new Set();

// GM side: shield a token whose actor the requesting player doesn't own. `user` is the sender the
// server names, who must own the caster. A request can skip the player's own client, so who may
// receive it is checked again here, and the GM builds the effects itself.
export async function applySf2eEffect({ tokenUuid, casterUuid } = {}, { user } = {}) {
  try {
    if (!globalThis.game?.user?.isGM) return false;
    const caster = await ownedActor(casterUuid, user);
    const token = caster ? await globalThis.fromUuid(tokenUuid) : null;
    const recipient = token?.documentName === "Token" ? token.actor : null;
    if (!recipient || hasImmunity(recipient) || shielding.has(recipient.uuid)) return false;
    // From the token's own scene: the GM may be looking at another one.
    if (isHostile(token, caster, token.parent?.tokens?.find((entry) => entry.actor === caster))) return false;
    shielding.add(recipient.uuid);
    try {
      return (await recipient.createEmbeddedDocuments("Item", shieldEffects(caster))).length > 0;
    } finally {
      shielding.delete(recipient.uuid);
    }
  } catch (err) {
    console.error(`${MODULE_ID} | Applying an SF2e effect failed`, err);
    return false;
  }
}

// `written` collects what an undo needs: the effects this user created, and the recipients only the
// GM could write to (this user can't delete effects there either).
async function shieldToken(token, caster, written) {
  const recipient = token.actor;
  if (recipient.isOwner) {
    const created = await recipient.createEmbeddedDocuments("Item", shieldEffects(caster));
    written.effectUuids.push(...created.map((effect) => effect.uuid));
    return created.length > 0;
  }
  const done = await requestApplySf2eEffect({ tokenUuid: token.document?.uuid, casterUuid: caster.uuid });
  if (done) written.byGm.push(recipient.name);
  return done;
}

// Hostile: on opposite sides (PF2e alliance), or, when either has no alliance, opposite token dispositions.
function isHostile(token, caster, casterToken) {
  const theirs = token?.actor?.alliance;
  const ours = caster?.alliance;
  if (theirs && ours) return theirs !== ours;
  const disposition = Number(token?.document?.disposition ?? token?.disposition);
  const own = Number(casterToken?.document?.disposition ?? casterToken?.disposition);
  return Number.isFinite(disposition) && Number.isFinite(own) && disposition * own < 0;
}

export async function iomedaesShield({ actor, targets = [] } = {}) {
  try {
    if (!actor) return null;
    const casterToken = actor.getActiveTokens?.()[0];
    const hostile = [...targets].filter((token) => token?.actor && token.actor !== actor && isHostile(token, actor, casterToken));
    if (hostile.length) {
      const names = hostile.map((token) => token.name ?? token.actor.name).join(", ");
      globalThis.ui?.notifications?.warn?.(t("Sf2e.Shield.Hostile", "Iomedae's Shield only protects allies, so it skips: {names}.", { names }));
    }
    const friendly = [...targets].filter((token) => !hostile.includes(token));
    if (anachronismActive()) {
      if (!await delegateToUpstream("iomedaesShield", { label: t("Sf2e.Shield.Title", "Iomedae's Shield"), targets: friendly })) return null;
      return { shielded: [], skipped: [], delegated: true };
    }
    const allies = friendly.filter((token) => token?.actor && token.actor !== actor);
    if (allies.length > MAX_ALLIES) {
      globalThis.ui?.notifications?.warn?.(t("Sf2e.Shield.TooMany", "Iomedae's Shield covers at most {n} allies!", { n: MAX_ALLIES }));
      return null;
    }
    const recipients = [casterToken ?? { actor }, ...allies];
    const shielded = [];
    const skipped = [];
    const unreachable = [];
    const immune = [];
    const written = { effectUuids: [], byGm: [] };
    for (const token of recipients) {
      const recipient = token.actor;
      if (hasImmunity(recipient)) {
        skipped.push(recipient.name);
        immune.push(recipient.name);
        continue;
      }
      try {
        const done = await shieldToken(token, actor, written);
        if (done) {
          shielded.push(recipient.name);
          continue;
        }
        if (done === null) unreachable.push(recipient.name);
      } catch (err) {
        console.error(`${MODULE_ID} | Iomedae's Shield failed for`, recipient.name, err);
      }
      skipped.push(recipient.name);
    }
    if (immune.length) {
      globalThis.ui?.notifications?.warn?.(t("Sf2e.Shield.StillImmune", "{names} still immune to Iomedae's Shield.", { names: immune.join(", ") }));
    }
    if (unreachable.length) {
      globalThis.ui?.notifications?.warn?.(t("Sf2e.Shield.NoGm", "No GM is connected, so Iomedae's Shield could not reach: {names}.", { names: unreachable.join(", ") }));
    }
    return { shielded, skipped, ...written };
  } catch (err) {
    console.error(`${MODULE_ID} | Iomedae's Shield failed`, err);
    return null;
  }
}
