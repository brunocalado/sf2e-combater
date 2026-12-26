/*!
 * SF2e Combater
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */
import { slugify as normalize } from "../engine/action/text.js";

function values(value) {
  if (Array.isArray(value)) return value;
  if (value instanceof Set) return Array.from(value);
  return value === undefined || value === null ? [] : [value];
}

function entryMatches(value, patterns) {
  const normalizedPatterns = patterns.map(normalize);
  const entryValues = [
    value,
    value?.slug,
    value?.name,
    value?.label,
    value?.sourceId,
    value?.system?.slug?.value,
    value?.system?.slug,
    value?.system?.source?.value,
    value?.system?.source?.id,
  ].map(normalize).filter(Boolean);

  return entryValues.some((entry) =>
    normalizedPatterns.some((pattern) =>
      entry === pattern
        || entry === `effect-${pattern}`
        || entry.includes(pattern),
    ),
  );
}

function entityHasCondition(entity, patterns) {
  const conditions = entity?.conditions;
  if (!conditions) return false;
  if (Array.isArray(conditions)) return conditions.some((condition) => entryMatches(condition, patterns));
  const slugs = Array.isArray(conditions.slugs) ? conditions.slugs : [];
  return slugs.some((slug) => entryMatches(slug, patterns));
}

function entityHasEffect(entity, patterns) {
  return values(entity?.effects).some((effect) => entryMatches(effect, patterns));
}

function profileHasState(profile, patterns) {
  return entityHasCondition(profile, patterns) || entityHasEffect(profile, patterns);
}

export function hasActiveStance(profile) {
  return values(profile?.combatState?.activeStances).length > 0 || profileHasState(profile, ["stance"]);
}
