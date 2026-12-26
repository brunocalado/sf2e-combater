/*!
 * SF2e Combater
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */
import { committedPosition, recordedMovementIds } from "../execution/movement.js";
import { canvasTokenById, tokenId } from "../execution/targets.js";
import { addRevertConflictWarning, canRestoreSnapshot } from "./transaction.js";

function currentPoint(document) {
  const { x, y, elevation } = committedPosition(document);
  return {
    x: Number(x),
    y: Number(y),
    ...(elevation === undefined ? {} : { elevation: Number(elevation) }),
  };
}

async function moveTokenTo(document, point) {
  const elevation = Number.isFinite(Number(point?.elevation)) ? { elevation: Number(point.elevation) } : {};
  if (typeof document.update === "function") {
    await document.update({ x: point.x, y: point.y, ...elevation }, { isUndo: true });
    return;
  }
  if (typeof document.move === "function") {
    await document.move(
      { x: point.x, y: point.y, ...elevation, action: "walk", explicit: true, checkpoint: true, snapped: true },
      { method: "api", isUndo: true },
    );
    return;
  }
  throw new Error("token movement API is unavailable");
}

// `reverted: false` means the token was left where it is, with the reason in `warnings`.
export async function revertMovement(op, { context, warnings }) {
  const token = canvasTokenById(op?.tokenId) ?? canvasTokenById(tokenId(context));
  const document = token?.document ?? token ?? null;
  if (!document) throw new Error("token is unavailable");

  if (!canRestoreSnapshot({
    current: currentPoint(document),
    expectedAfter: op?.expectedAfter,
    warnings,
    label: "movement",
  })) return { reverted: false };

  // An empty list is a move Foundry did not record (outside combat): walk it back by hand below.
  if (op?.movementIds?.length !== 0) {
    const recorded = recordedMovementIds(document);
    const ids = new Set(op?.movementIds);
    if (ids.size && recorded.length && !ids.has(recorded.at(-1))) {
      addRevertConflictWarning(warnings, "movement");
      return { reverted: false };
    }
    // Foundry drops the move it reverts with everything recorded after it, so the oldest id takes
    // every later leg of the same step along.
    const first = recorded.find((id) => ids.has(id));
    if (!first || !(await document.revertRecordedMovement(first))) {
      throw new Error("recorded movement could not be reverted");
    }
    return { reverted: true };
  }

  const steps = Array.isArray(op?.path) && op.path.length > 1
    ? op.path.slice(0, -1).reverse()
    : (op?.origin ? [op.origin] : []);
  if (!steps.length) throw new Error("token is unavailable");

  for (const step of steps) {
    await moveTokenTo(document, step);
  }
  return { reverted: true };
}
