/*!
 * SF2e Combater
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */
function numeric(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

export function movementFootprintForToken(value) {
  // Already a footprint (reachableAttackCenters passes one): a Large creature is 2x2, not 1x1.
  if (Number(value?.widthCells) > 0 && Number(value?.heightCells) > 0) {
    return { widthCells: Number(value.widthCells), heightCells: Number(value.heightCells) };
  }
  const token = value?.token ?? value ?? {};
  const document = token.document ?? token;
  return {
    widthCells: Math.max(1, numeric(document.width ?? token.width, 1) || 1),
    heightCells: Math.max(1, numeric(document.height ?? token.height, 1) || 1),
  };
}

export function movementPlacementForCenter(center, value, gridSize) {
  const footprint = value?.widthCells && value?.heightCells ? value : movementFootprintForToken(value);
  return {
    center,
    x: center.x - (footprint.widthCells * gridSize) / 2,
    y: center.y - (footprint.heightCells * gridSize) / 2,
    width: footprint.widthCells * gridSize,
    height: footprint.heightCells * gridSize,
  };
}

function footprintCellCount(value) {
  return Math.max(1, Math.ceil(Number(value ?? 1) || 1));
}

export function movementFootprintCentersForToken(center, value, gridSize, { maxCells = 64 } = {}) {
  if (!center) return [];
  const footprint = movementFootprintForToken(value);
  const columns = footprintCellCount(footprint.widthCells);
  const rows = footprintCellCount(footprint.heightCells);
  if ((columns === 1 && rows === 1) || columns * rows > maxCells) return [center];

  const placement = movementPlacementForCenter(center, { widthCells: columns, heightCells: rows }, gridSize);
  const centers = [];
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      centers.push({
        x: placement.x + (column + 0.5) * gridSize,
        y: placement.y + (row + 0.5) * gridSize,
      });
    }
  }
  return centers;
}

// Foundry's own grid measurement (canvas.grid.measurePath) is the authoritative PF2e distance --
// it applies the real 5-10-5 alternating diagonal rule, confirmed live against the actual engine
// (two fresh diagonal squares price at 5+10=15 ft, not a flat 10 ft). A simpler edge-gap
// approximation (Chebyshev distance + one grid unit) looked equivalent for a direct-adjacency or
// orthogonal check, but silently under-counts a diagonal gap -- do not "simplify" this back to an
// edge-arithmetic formula without re-verifying against a live canvas.grid.measurePath call.
export function measurePathFeet(from, to) {
  try {
    const path = globalThis.canvas?.grid?.measurePath?.([from, to]);
    const distance = path?.distance ?? path;
    if (Number.isFinite(distance)) return distance;
  } catch (_error) {
    // Fall back to a grid-cell measurement when Foundry's measurePath is unavailable.
  }
  const size = Number(globalThis.canvas?.grid?.size ?? globalThis.canvas?.scene?.grid?.size) || 1;
  const gridDistance = Number(globalThis.canvas?.scene?.grid?.distance ?? globalThis.canvas?.grid?.distance) || size;
  const cells = Math.round(Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y)) / size);
  return cells * gridDistance;
}

// Shortest real path distance between two footprints (each may span multiple grid cells for a
// Large+ creature) -- samples every cell-center pair and keeps the minimum, so a big creature's
// nearest edge (not its own center) anchors the measurement.
export function footprintPathDistanceFeet(originCenter, originValue, targetCenter, targetValue, gridSize) {
  if (!originCenter || !targetCenter) return null;
  const size = Number(gridSize ?? globalThis.canvas?.grid?.size ?? globalThis.canvas?.scene?.grid?.size) || 1;
  const fromCenters = movementFootprintCentersForToken(originCenter, originValue, size);
  const toCenters = movementFootprintCentersForToken(targetCenter, targetValue, size);
  let shortest = Infinity;
  for (const from of fromCenters) {
    for (const to of toCenters) {
      shortest = Math.min(shortest, measurePathFeet(from, to));
    }
  }
  return Number.isFinite(shortest) ? shortest : null;
}

// How many squares apart two placements are on each axis: 0 on the same rows or columns, 1 when they
// touch. A footprint of several squares counts from its nearest one.
function squaresApart(left, right, gridSize) {
  const count = (gap) => {
    const squares = gap / gridSize;
    // Off the grid a part of a square counts as a whole one; the margin only absorbs float error.
    return squares < -0.01 ? 0 : Math.max(0, Math.ceil(squares - 0.01)) + 1;
  };
  return {
    across: count(Math.max(right.x - (left.x + left.width), left.x - (right.x + right.width))),
    down: count(Math.max(right.y - (left.y + left.height), left.y - (right.y + right.height))),
  };
}

function twoDiagonals({ across, down }) {
  return across === 2 && down === 2;
}

// Player Core p.418: a 10-foot reach covers two squares diagonally, though two diagonals count as
// 15 feet. That holds for reach only (never a range or an area), and for no other reach: 15 feet
// still stops short of a third diagonal.
export function reachDistanceFeet(originCenter, originValue, targetCenter, targetValue, reachFeet, gridSize) {
  const feet = footprintPathDistanceFeet(originCenter, originValue, targetCenter, targetValue, gridSize);
  if (Number(reachFeet) !== 10 || feet !== 15 || !diagonalReachApart(originCenter, originValue, targetCenter, targetValue, gridSize)) return feet;
  return 10;
}

// Exactly two diagonals away: the one placement a 10-foot reach treats differently.
export function diagonalReachApart(originCenter, originValue, targetCenter, targetValue, gridSize) {
  // A hex grid has no diagonals.
  if (!originCenter || !targetCenter || globalThis.canvas?.grid?.isHexagonal === true) return false;
  const size = Number(gridSize ?? globalThis.canvas?.grid?.size ?? globalThis.canvas?.scene?.grid?.size) || 1;
  return twoDiagonals(squaresApart(
    movementPlacementForCenter(originCenter, movementFootprintForToken(originValue), size),
    movementPlacementForCenter(targetCenter, movementFootprintForToken(targetValue), size),
    size,
  ));
}

// The same count from two placements alone, for callers with no canvas to measure on: every second
// diagonal costs 10 feet.
export function placementReachFeet(left, right, metrics, reachFeet) {
  const { across, down } = squaresApart(left, right, metrics.pixelSize);
  if (Number(reachFeet) === 10 && metrics.sceneDistance === 5 && twoDiagonals({ across, down })) return 10;
  return (Math.max(across, down) + Math.floor(Math.min(across, down) / 2)) * metrics.sceneDistance;
}

// An entity's stored distance, as this reach counts it. Whoever writes `distance` also writes
// `diagonalReach` when the two stand two diagonals apart, which the number alone cannot say.
export function distanceForReach(entity, reachFeet) {
  const feet = Number(entity?.distance ?? Infinity);
  return Number(reachFeet) === 10 && feet === 15 && entity.diagonalReach === true ? 10 : feet;
}
