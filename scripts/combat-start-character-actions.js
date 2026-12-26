/*!
 * SF2e Combater
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */
import { compendiumUuid } from './system.js';
import { MODULE_ID } from './constants.js';
import { setting, SETTINGS } from './settings.js';

const raisedShieldEffectUuid = () => compendiumUuid('equipment-effects', '2YgXoHvJfrDHucMr');

function combatantToken(combatant) {
  return combatant?.token?.object ?? canvas?.tokens?.get?.(combatant?.tokenId) ?? null;
}

function playerCharacters(combat) {
  return Array.from(combat?.combatants ?? [])
    .map((combatant) => ({ actor: combatant?.actor, token: combatantToken(combatant) }))
    .filter(({ actor, token }) => actor?.type === 'character' && token?.document);
}

function hasDefendActivity(actor) {
  const selected = actor?.system?.exploration;
  if (!selected?.length && !selected?.size) return false;
  return Array.from(selected).some((id) => actor.items?.get?.(id)?.slug === 'defend');
}

function heldUsableShield(actor) {
  const shield = actor?.heldShield;
  return shield && !shield.isBroken && !shield.isDestroyed;
}

function hasRaisedShield(actor) {
  return actor?.itemTypes?.effect?.some((effect) =>
    effect.sourceId === raisedShieldEffectUuid() ||
    ['raise-a-shield', 'effect-raise-a-shield'].includes(effect.slug));
}

async function raiseDefendingShields(characters) {
  const raiseAShield = game.pf2e?.actions?.raiseAShield;
  if (typeof raiseAShield !== 'function') return;

  for (const { actor } of characters) {
    if (!hasDefendActivity(actor) || !heldUsableShield(actor) || hasRaisedShield(actor)) continue;
    try {
      await raiseAShield({ actors: [actor] });
      const effect = actor.itemTypes.effect.find((item) =>
        item.sourceId === raisedShieldEffectUuid() ||
        ['raise-a-shield', 'effect-raise-a-shield'].includes(item.slug));
      if (effect && effect.system?.duration?.value !== 0) {
        await effect.update({ 'system.duration.value': 0 });
      }
    } catch (error) {
      console.warn(`${MODULE_ID} | Could not raise ${actor.name}'s shield at combat start:`, error);
    }
  }
}

export async function applyCombatStartCharacterActions(combat) {
  if (!game.user?.isActiveGM || !combat) return;
  if (!setting(SETTINGS.raisePcShieldsWhenDefending)) return;
  await raiseDefendingShields(playerCharacters(combat));
}
