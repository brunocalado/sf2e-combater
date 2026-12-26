/*!
 * SF2e Combater
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */
// Small utilities genuinely shared across the atomization, minion-row, and tab-assembly concerns
// split out of builder.js -- everything else in those three areas turned out to be single-concern
// once traced, so this file stays intentionally tiny.

export function actionBuilderKey(action) {
  return action?.id
    ?? action?.uuid
    ?? action?.item?.uuid
    ?? action?.slug
    ?? action?.name
    ?? "unknown-action";
}

export function resolveBuilderAction(key, lookup) {
  const exact = lookup(key);
  // The "-after-draw" row stands for a Strike the planner may use once its plan draws the weapon. In a
  // draft, the step that draws it answers for that (draft-helpers.js): alone, the row can't be used.
  if (exact && !exact.requiresDrawnWeaponId) return exact;
  // The planner gives repeated attacks unique IDs for plan search/MAP. They
  // still execute the original Strike. Older drafts saved these decorated IDs,
  // including the trailing strike atom from a repeated Reload -> Strike.
  const baseKey = String(key ?? "").replace(/-map-[1-9]\d*(?:-strike)?$/u, "");
  // SF2e: a Solar Flare planned for an aspect (strike-solar-flare-photon) is the plain Solar Flare
  // once the earlier Attune has switched to that aspect.
  if (/^strike-solar-flare-(?:photon|graviton)$/u.test(baseKey)) {
    const flare = (baseKey !== key ? lookup(baseKey) : null) ?? lookup("strike-solar-flare");
    if (flare?.source === "strike") return flare;
  }
  // A move-then-Strike planned while out of reach (Stride -> Strike) that isn't offered any more, because the
  // move already happened or the foe came close: the plain Strike with the same weapon is what's left to do.
  const moved = /^(?:stand-)?(?:stride|step)-strike-(.+)$/u.exec(baseKey)?.[1];
  if (moved) {
    const plain = lookup(moved.startsWith("strike-") ? moved : `strike-${moved}`);
    if (plain?.source === "strike") return plain;
  }
  // A Strike planned for after the draw is the plain Strike once the weapon is in hand.
  const drawn = /^(.+)-after-draw$/u.exec(baseKey)?.[1];
  if (drawn) {
    const plain = lookup(drawn);
    return plain?.source === "strike" ? plain : null;
  }
  if (baseKey === key) return null;
  const strike = lookup(baseKey);
  return strike?.source === "strike" && !strike.activityProfile?.requiresDistinctTargets ? strike : null;
}

export function scoreValue(action) {
  const score = Number(action?.score);
  return Number.isFinite(score) ? score : 0;
}

export function actionName(action) {
  return String(action?.name ?? action?.label ?? actionBuilderKey(action));
}
