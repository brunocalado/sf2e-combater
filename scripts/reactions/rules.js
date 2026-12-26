/*!
 * SF2e Combater
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */
// Which reaction answers which event.
//
// Curated rules are exact: each is a small test over the event and where the creatures stand, keyed
// by the reaction's slug. A rule returns false, true, or { note } with one line that helps decide.
// Adding a reaction is adding an entry here; nothing else changes.
//
// Reactions without a rule are offered as "may apply" from their own Trigger text, parsed into who
// does what to whom and how near (see trigger-text.js and possibleMatch).

import { t } from "../i18n.js";
import { amendedCheck } from "./amend.js";
import { EVENT_KIND } from "./events.js";
import { TRIGGER, parseTrigger } from "./trigger-text.js";
import { killStealReady, turnHitTally } from "../systems/sf2e/automation/kill-steal.js";

const PHYSICAL = new Set(["bludgeoning", "piercing", "slashing", "bleed"]);

function has(event, trait) {
  return event.traits.includes(trait);
}

function stepNote(event) {
  return event.maybeStep ? { note: t("Reactions.NoteMaybeStep", "Not if that was a Step.") } : true;
}

// An enemy in reach does something that lets its guard down, or leaves a square in reach.
function provokes(event, ctx) {
  if (!ctx.sourceIsEnemy) return false;
  if (event.kind === EVENT_KIND.MOVE) return ctx.pathPassed(ctx.reachFeet) ? stepNote(event) : false;
  if (!(ctx.sourceReachFeet <= ctx.reachFeet)) return false;
  if (event.kind === EVENT_KIND.ACTION_USED || event.kind === EVENT_KIND.SPELL_CAST) {
    if (has(event, "move")) return true;
    return has(event, "manipulate");
  }
  return event.kind === EVENT_KIND.STRIKE && event.ranged === true;
}

function shieldOf(actor) {
  return actor?.attributes?.shield ?? actor?.system?.attributes?.shield ?? null;
}

function shieldRaised(actor) {
  const shield = shieldOf(actor);
  if (shield?.broken === true || shield?.destroyed === true) return false;
  return shield?.raised === true || actor?.heldShield?.isRaised === true;
}

const DEGREE_CHANGE = {
  "criticalSuccess-success": ["Reactions.NoteCriticalToHit", "Would turn this critical hit into a hit."],
  "success-failure": ["Reactions.NoteHitToMiss", "Would turn this hit into a miss."],
  "failure-criticalFailure": ["Reactions.NoteMissToCritical", "Would turn this miss into a critical miss."],
};

/**
 * A circumstance bonus to the AC an attack was rolled against, and the line that says what it would
 * do. The reaction stays usable when it would change nothing: the table may count something the card
 * does not show.
 */
function acBonus(event, bonus) {
  const missing = bonus - (event.dcCircumstance ?? 0);
  if (missing <= 0) return { note: t("Reactions.NoteAlreadyCircumstance", "The AC already has a +{bonus} circumstance bonus.", { bonus: event.dcCircumstance }) };
  const amend = { side: "dc", bonus: missing, type: "circumstance" };
  const check = amendedCheck(event, amend);
  if (!check) return { amend };
  const change = DEGREE_CHANGE[`${check.from}-${check.outcome}`];
  return { amend, note: change ? t(...change) : t("Reactions.NoteNoChange", "Would not change the result.") };
}

const REACTIVE_STRIKE = { strike: true, match: (event, ctx) => provokes(event, ctx) };

export const REACTION_RULES = Object.freeze({
  "reactive-strike": REACTIVE_STRIKE,
  "attack-of-opportunity": REACTIVE_STRIKE,

  "shield-block": {
    match(event, ctx) {
      if (event.kind !== EVENT_KIND.DAMAGE_ROLL || !ctx.targetIsReactor || !shieldRaised(ctx.reactor.actor)) return false;
      if (event.damageTypes.length && !event.damageTypes.some((type) => PHYSICAL.has(type))) return false;
      const hardness = Number(shieldOf(ctx.reactor.actor)?.hardness);
      if (!Number.isFinite(hardness) || hardness <= 0 || event.amount === null) return true;
      return { note: t("Reactions.NoteShieldBlock", "Hardness {hardness} against {amount} damage (before resistances).", { hardness, amount: event.amount }) };
    },
  },
  // SF2e operative: an ally ended their turn having hit one creature twice (tally from kill-steal.js).
  "kill-steal": {
    match: (event, ctx) => event.kind === EVENT_KIND.TURN_END && ctx.sourceIsAlly === true
      && killStealReady(turnHitTally(ctx.source?.combatant?.id)),
  },
  ferocity: {
    whenDown: true,
    match: (event, ctx) => event.kind === EVENT_KIND.DAMAGE_TAKEN && ctx.targetIsReactor
      && Number(ctx.reactor.actor?.system?.attributes?.hp?.value ?? ctx.reactor.actor?.hitPoints?.value) === 0,
  },

  // SF2e envoy: a creature targets an ally within 60 feet with an attack.
  "watch-out": {
    match: (event, ctx) => event.kind === EVENT_KIND.STRIKE && !ctx.sourceIsReactor
      && ctx.targets.some((target) => ctx.isAlly(target.actor, target.token) && ctx.feetTo(target.token) <= 60)
      && acBonus(event, 2),
  },

  // Monster abilities whose trigger lives in the rules glossary, not on the item.
  buck: { match: (event, ctx) => event.slug === "mount" && !ctx.sourceIsReactor && ctx.sourceReachFeet <= ctx.reachFeet },
  // An ally ends a move action adjacent to the goblin.
  "goblin-scuttle": { match: (event, ctx) => event.kind === EVENT_KIND.MOVE && ctx.sourceIsAlly && ctx.moveEndFeet <= 5 },
});

const VARIANT = /^(.*\S)\s*\([^()]*\)\s*$/;

const nameKey = (name) => String(name ?? "").toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

/**
 * The curated rule for a reaction. "Attack of Opportunity (Jaws Only)" follows the rule of the name
 * before the parentheses; "Shield Block Mastery" is its own ability and does not follow Shield Block.
 */
export function ruleFor(slug, name = "") {
  const key = String(slug ?? "");
  if (REACTION_RULES[key]) return REACTION_RULES[key];
  const base = VARIANT.exec(String(name ?? ""))?.[1];
  if (!base) return null;
  return REACTION_RULES[nameKey(base)] ?? null;
}

// --- Reactions without a curated rule: read from their Trigger text --------------------------------

function sourceRole(ctx) {
  if (!ctx.source) return null;
  if (ctx.sourceIsReactor) return "self";
  if (ctx.sourceIsAlly) return "ally";
  return ctx.sourceIsEnemy ? "enemy" : "other";
}

function targetRole(target, ctx) {
  if (target.combatant?.id === ctx.reactor.combatant?.id) return "self";
  if (ctx.isAlly(target.actor, target.token)) return "ally";
  return ctx.isEnemy(target.actor, target.token) ? "enemy" : "other";
}

/**
 * Whether a creature in `actual` role is one the trigger names. "any" (a creature) excludes the
 * reactor itself, and for the one doing something hostile (attacking, casting, moving past) also
 * its allies: a reaction that answers an ally's action says "an ally".
 */
function roleOk(roles, actual, { hostile = false } = {}) {
  if (!roles) return true;
  if (actual === null) return roles.includes("any") || roles.includes("enemy");
  if (actual === "self") return roles.includes("self");
  if (actual === "ally") return roles.includes("ally") || (roles.includes("any") && !hostile);
  if (actual === "enemy") return roles.includes("enemy") || roles.includes("any");
  return roles.includes("any");
}

// The event's targets the trigger's patient names; null when the event names no targets at all.
function patients(roles, ctx, options) {
  if (!ctx.targets.length) return null;
  return ctx.targets.filter((target) => roleOk(roles, targetRole(target, ctx), options));
}

function outcomeOk(clause, event) {
  return !clause.outcomes?.length || clause.outcomes.includes(event.outcome);
}

function modeOk(clause, event) {
  if (!clause.mode) return true;
  return clause.mode === "ranged" ? event.ranged === true : event.ranged !== true;
}

function clauseMatch(clause, parsed, event, ctx) {
  const feet = parsed.reach ? ctx.reachFeet : parsed.rangeFeet;
  // With no range written, a limit can only be the reactor's reach.
  const byReach = parsed.reach || feet === null || feet === undefined;
  // A range is about the creature it is written next to: "an ally within 15 feet is hit" measures
  // the ally, not the attacker. With no creature named beside it, everyone involved must be near.
  const rangeRole = parsed.reach ? null : parsed.rangeRole ?? null;
  const names = (roles) => Boolean(rangeRole && roles?.includes(rangeRole));
  const onAgent = names(clause.agent);
  const onPatient = names(clause.patient);
  const near = (limit = feet) => limit === null || limit === undefined || !ctx.source || ctx.sourceIsReactor
    || (limit === feet && onPatient && !onAgent) || (byReach ? ctx.sourceReachFeet : ctx.distanceFeet) <= limit;
  const nearTargets = (list) => {
    if (feet === null || feet === undefined || !list || (onAgent && !onPatient)) return true;
    if (!onPatient) return list.some((target) => targetRole(target, ctx) === "self" || ctx.feetTo(target.token, { reach: byReach }) <= feet);
    const scoped = list.filter((target) => {
      const role = targetRole(target, ctx);
      return role === rangeRole || (rangeRole === "any" && role !== "self");
    });
    return !scoped.length || scoped.some((target) => ctx.feetTo(target.token, { reach: byReach }) <= feet);
  };
  const agent = (options) => roleOk(clause.agent, sourceRole(ctx), options);
  const hostile = { hostile: true };
  // "You are hit": by whom is unsaid, and an ally's stray attack is not what the trigger means.
  const attacker = () => roleOk(clause.agent ?? ["any"], sourceRole(ctx), hostile);

  switch (clause.type) {
    case TRIGGER.HIT:
    case TRIGGER.MISS: {
      if (event.kind !== EVENT_KIND.STRIKE || !outcomeOk(clause, event) || !modeOk(clause, event) || !attacker()) return false;
      const hit = patients(clause.patient, ctx);
      if (clause.patient && !hit?.length) return false;
      return near() && nearTargets(hit);
    }
    case TRIGGER.TARGETED: {
      if (!attacker()) return false;
      if (event.kind === EVENT_KIND.STRIKE && clause.attack) {
        if (!modeOk(clause, event)) return false;
        const hit = patients(clause.patient, ctx);
        if (clause.patient && !hit?.length) return false;
        return near() && nearTargets(hit);
      }
      // A spell card names no targets: whoever the trigger protects may be one of them.
      return event.kind === EVENT_KIND.SPELL_CAST && clause.spell === true && !ctx.sourceIsReactor && near();
    }
    case TRIGGER.DAMAGE: {
      if (event.kind !== EVENT_KIND.DAMAGE_ROLL && event.kind !== EVENT_KIND.DAMAGE_TAKEN) return false;
      if (!agent(hostile)) return false;
      const hurt = patients(clause.patient, ctx);
      if (!hurt?.length) return false;
      if (clause.damageTypes?.length && event.damageTypes.length && !event.damageTypes.some((type) => clause.damageTypes.includes(type))) return false;
      return near() && nearTargets(hurt);
    }
    case TRIGGER.DOWNED: {
      if (event.kind !== EVENT_KIND.DAMAGE_TAKEN || !agent()) return false;
      const fallen = patients(clause.patient, ctx)?.filter((target) => target.hp === 0);
      return Boolean(fallen?.length) && near() && nearTargets(fallen);
    }
    case TRIGGER.SPELL:
      return event.kind === EVENT_KIND.SPELL_CAST && (clause.agent ? agent(hostile) : attacker()) && near();
    case TRIGGER.PROVOKE: {
      if (!agent(hostile)) return false;
      const limit = feet ?? (ctx.sourceIsReactor ? null : ctx.reachFeet);
      if (event.kind === EVENT_KIND.MOVE) {
        if (!clause.traits.includes("move")) return false;
        return ctx.sourceIsReactor || ctx.pathPassed(limit, { range: !byReach }) ? stepNote(event) : false;
      }
      const acted = event.kind === EVENT_KIND.ACTION_USED || event.kind === EVENT_KIND.SPELL_CAST
        ? clause.traits.some((trait) => has(event, trait))
        : event.kind === EVENT_KIND.STRIKE && clause.traits.includes("attack");
      return acted && near(limit);
    }
    case TRIGGER.LEAVE: {
      if (event.kind !== EVENT_KIND.MOVE || !agent(hostile)) return false;
      if (ctx.sourceIsReactor) return true;
      return (byReach ? ctx.moveStartReachFeet : ctx.moveStartFeet) <= (feet ?? ctx.reachFeet) ? stepNote(event) : false;
    }
    case TRIGGER.ENTER: {
      // "Enters the room" names a place only the GM knows; a distance from the reactor can be checked.
      if (event.kind !== EVENT_KIND.MOVE || !agent(hostile)) return false;
      // The reactor's own move ("you end your movement adjacent to an enemy"): it knows where it stopped.
      if (ctx.sourceIsReactor) return true;
      if (feet === null || feet === undefined) return false;
      return ctx.moveEndFeet <= feet && (clause.endOnly === true || ctx.moveStartFeet > feet);
    }
    case TRIGGER.SAVE:
      return event.kind === EVENT_KIND.SAVE && agent() && outcomeOk(clause, event) && near();
    case TRIGGER.CHECK:
      return event.kind === EVENT_KIND.SKILL_CHECK && agent() && outcomeOk(clause, event) && near();
    case TRIGGER.CONDITION: {
      if (event.kind !== EVENT_KIND.CONDITION || !agent()) return false;
      if ((clause.lost === true) !== (event.lost === true)) return false;
      if (clause.conditions?.length && !clause.conditions.some((slug) => event.conditions?.includes(slug))) return false;
      const afflicted = patients(clause.patient ?? ["self"], ctx);
      return Boolean(afflicted?.length) && near() && nearTargets(afflicted);
    }
    case TRIGGER.ACTION: {
      // A named action shows up as its skill check (Trip, Escape) or as its card (Raise a Shield).
      if (event.kind !== EVENT_KIND.SKILL_CHECK && event.kind !== EVENT_KIND.ACTION_USED && event.kind !== EVENT_KIND.STRIKE) return false;
      if (!clause.slugs.includes(event.slug) || !agent() || !outcomeOk(clause, event)) return false;
      const aimed = patients(clause.patient, ctx);
      if (clause.patient && aimed && !aimed.length) return false;
      return near() && nearTargets(aimed);
    }
    case TRIGGER.INITIATIVE:
      return event.kind === EVENT_KIND.INITIATIVE && agent() && near();
    case TRIGGER.TURN_START:
      return event.kind === EVENT_KIND.TURN_START && agent(hostile) && near();
    case TRIGGER.TURN_END:
      return event.kind === EVENT_KIND.TURN_END && agent(hostile) && near();
    default:
      return false;
  }
}

/**
 * A reaction with no curated rule, judged from its Trigger text (see trigger-text.js). The text is
 * read for who does what to whom and how near; a trigger that reads as nothing recognisable, or
 * names a place rather than a creature, is never offered. A creature at 0 HP only answers its own
 * fall ("is reduced to 0 Hit Points").
 */
export function possibleMatch(reaction, event, ctx) {
  const parsed = parseTrigger(reaction?.trigger);
  for (const clause of parsed.clauses) {
    if (ctx.reactorDown && !(clause.type === TRIGGER.DOWNED && clause.patient?.includes("self"))) continue;
    const result = clauseMatch(clause, parsed, event, ctx);
    if (result) return result;
  }
  return false;
}
