/*!
 * SF2e Combater
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */
import { slugify } from "../engine/action/text.js";

// Battle-form Strike model. A polymorph battle form (Animal Form, Insect Form) replaces the caster's Strikes
// with the form's unarmed attacks: a FIXED attack modifier and fixed damage per spell rank, plus temp HP.
//   Animal Form  rank 2: +9 attack, +1 damage, 5 temp HP; 3: +14, +5, 10; 4: +16, +9, 15;
//     5: +18, +7 and doubled dice, 20. Best single Strike across the shapes: 2d8 (avg 9).
//   Insect Form  rank 3: +13, +2, 10 temp HP; 4: +16, +6, 15; 5: +18, +2 and doubled dice, 20.
//     Best Strike: beetle mandibles 2d10 (avg 11).
// Ranks not listed use the highest listed rank at or below them.
function row(attack, bonus, dice, tempHp, avgDie) {
  return { attack, averageDamage: dice * avgDie + bonus, tempHp };
}

const ANIMAL_FORM = { 2: row(9, 1, 2, 5, 4.5), 3: row(14, 5, 2, 10, 4.5), 4: row(16, 9, 2, 15, 4.5), 5: row(18, 7, 4, 20, 4.5) };
const INSECT_FORM = { 3: row(13, 2, 2, 10, 5.5), 4: row(16, 6, 2, 15, 5.5), 5: row(18, 2, 4, 20, 5.5) };

export const BATTLE_FORM_TABLES = {
  "animal-form": ANIMAL_FORM,
  "insect-form": INSECT_FORM,
};

const FORM_EFFECT_PATTERN = /(?:^|-)(?:animal-form|insect-form|battle-form|plant-form|elemental-form|dragon-form|aerial-form|monstrosity-form)(?:$|-)/;

// Survival: a point of form temp HP is worth about half a plan point (modest on purpose; AC is not modeled).
export const BATTLE_FORM_TEMP_HP_VALUE = 0.5;

function atOrBelow(table, rank) {
  const ranks = Object.keys(table).map(Number).filter((entry) => entry <= rank).sort((a, b) => b - a);
  return ranks.length ? table[ranks[0]] : null;
}

// Any battle-form step, whatever rank: the planner puts it before the Strikes it changes.
export function isBattleFormStep(step) {
  const action = step?.action ?? step ?? {};
  return [step?.slug, step?.id, action?.slug, action?.name].map((value) => slugify(String(value ?? ""))).some((slug) => BATTLE_FORM_TABLES[slug]);
}

// The form a step would put the actor in, priced for the rank it is cast at, or null when the step is no battle form.
export function battleFormForStep(step) {
  const action = step?.action ?? step ?? {};
  const slugs = [step?.slug, step?.id, action?.slug, action?.name].map((value) => slugify(String(value ?? ""))).filter(Boolean);
  const key = slugs.find((slug) => BATTLE_FORM_TABLES[slug]);
  if (!key) return null;
  const rank = Number(step?.castRank ?? step?.rank ?? action?.castRank ?? action?.rank);
  if (!Number.isFinite(rank)) return null;
  const model = atOrBelow(BATTLE_FORM_TABLES[key], rank);
  return model ? { id: key, rank, ...model } : null;
}

// True when the actor already wears a battle form: its Strikes are then the form's own and the reader already
// prices them, so nothing may be boosted a second time. The system's own signal comes first (the BattleForm rule
// element sets actor.flags.sf2e.battleForm and the "battle-form" roll option, which the profile reader exposes as
// profile.battleForm); a form effect or condition slug is the fallback.
export function actorInBattleForm(profile) {
  if (profile?.battleForm === true || profile?.combatState?.battleForm === true) return true;
  const entries = [
    ...(Array.isArray(profile?.effects) ? profile.effects : []),
    ...(Array.isArray(profile?.conditions) ? profile.conditions : []),
    ...(Array.isArray(profile?.conditions?.slugs) ? profile.conditions.slugs : []),
  ];
  return entries.some((entry) => FORM_EFFECT_PATTERN.test(slugify(String(entry?.slug ?? entry?.name ?? entry ?? ""))));
}
