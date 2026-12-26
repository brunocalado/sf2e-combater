/*!
 * SF2e Combater
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */
// Reach and distance between token documents, without the canvas: the GM's client matches
// reactions for combats on scenes it may not be viewing, so only document data is used.

function numeric(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

export function sceneMetrics(scene) {
  const pixelSize = numeric(scene?.grid?.size, 100) || 100;
  const sceneDistance = numeric(scene?.grid?.distance, 5) || 5;
  return { pixelSize, sceneDistance, pixelsPerFoot: pixelSize / sceneDistance };
}

// The cubes a token fills, in squares along each axis; `position` stands it somewhere else, at its own
// height unless it says another. A Tiny creature has its whole square, wherever in it the token is drawn.
function occupied(token, position, { pixelSize, sceneDistance }) {
  const width = numeric(token.width, 1);
  const height = numeric(token.height, 1);
  const tiny = width < 1 || height < 1;
  const span = (pixels, size) => {
    const start = tiny ? Math.floor(pixels / pixelSize) : pixels / pixelSize;
    return [start, start + Math.max(1, size)];
  };
  const feetUp = numeric(position?.elevation ?? token.elevation, 0) / sceneDistance;
  return {
    x: span(numeric(position?.x ?? token.x, 0), width),
    y: span(numeric(position?.y ?? token.y, 0), height),
    z: [feetUp, feetUp + numeric(token.depth, 1)],
  };
}

// How many squares apart along one axis: 0 when they share it, 1 when they touch. A creature standing
// between squares counts from the nearer one, as the system counts it; the margin absorbs float error.
function squaresApart([startA, endA], [startB, endB]) {
  if (startA < endB && startB < endA) return 0;
  const [low, high, length] = startA < startB ? [startA, startB, endA - startA] : [startB, startA, endB - startB];
  return Math.max(0, Math.floor(high + 1e-6) - (Math.ceil(low - 1e-6) + Math.ceil(length - 1e-6))) + 1;
}

// Every second diagonal costs 10 feet (Player Core p.413). A 10-foot reach covers two of them all the
// same (p.418); a range or an area of 10 feet does not. The book gives no cost for a step along all
// three axes at once: 1.75 is the system's estimate, so the count is the one a GM reads on the canvas.
function squaresCounted(counts, reachesTwoDiagonals) {
  const [few, middle, many] = counts.toSorted((left, right) => left - right);
  const total = Math.floor(few * 1.75 + (middle - few) * 1.5 + (many - middle));
  return reachesTwoDiagonals && middle >= 2 && total === 3 ? 2 : total;
}

// Without squares there are no diagonals to alternate: the scene's own grid measures, viewed or not.
function measuredFeet(grid, tokenA, tokenB, positionA) {
  const point = (token, position) => ({
    x: numeric(position?.x ?? token.x, 0),
    y: numeric(position?.y ?? token.y, 0),
    elevation: numeric(position?.elevation ?? token.elevation, 0),
  });
  return Math.round(grid.measurePath([point(tokenA, positionA), point(tokenB, null)]).distance);
}

// Feet between two tokens: adjacent is 5, overlapping is 0. Diagonals count 5-10-5, and height counts
// like the other two directions. With `reachFeet` the count is that reach's, which differs for 10 feet
// alone.
export function feetBetween(tokenA, tokenB, { positionA = null, reachFeet = null } = {}) {
  if (!tokenA || !tokenB) return Infinity;
  if (tokenA.parent && tokenB.parent && tokenA.parent !== tokenB.parent && tokenA.parent.id !== tokenB.parent.id) return Infinity;
  const scene = tokenA.parent ?? tokenB.parent;
  const metrics = sceneMetrics(scene);
  if (scene?.grid?.isSquare === false) return measuredFeet(scene.grid, tokenA, tokenB, positionA);
  const a = occupied(tokenA, positionA, metrics);
  const b = occupied(tokenB, null, metrics);
  const counts = ["x", "y", "z"].map((axis) => squaresApart(a[axis], b[axis]));
  return squaresCounted(counts, Number(reachFeet) === 10 && metrics.sceneDistance === 5) * metrics.sceneDistance;
}

// Where the system looks from to light an aura's squares: the owner's center, and an eighth of its size
// to each side.
const VANTAGES = [[0, 0], [0, 1], [1, 0], [0, -1], [-1, 0]];

/**
 * Whether nothing solid keeps an aura of `feet` from a creature: with no line of effect from its
 * origin, an area does nothing (Player Core p.419). As the system judges it: one of the creature's
 * squares, inside the area, is in sight of the owner. The walls are read from the scene, so it answers
 * for scenes nobody is viewing. `sourceAt` and `creatureAt` stand them somewhere else; `sense` is what
 * the walls have to stop.
 */
export function auraReaches(sourceToken, creatureToken, feet, { sense = "move", sourceAt = null, creatureAt = null } = {}) {
  const scene = sourceToken.parent;
  const backend = globalThis.CONFIG?.Canvas?.polygonBackends?.[sense];
  const level = scene?.levels?.get?.(sourceToken.level);
  if (!backend || !level) return true;
  const metrics = sceneMetrics(scene);
  const { pixelSize, sceneDistance } = metrics;
  const middle = (token, at) => ({
    x: numeric(at?.x ?? token.x, 0) + (numeric(token.width, 1) * pixelSize) / 2,
    y: numeric(at?.y ?? token.y, 0) + (numeric(token.height, 1) * pixelSize) / 2,
  });
  const center = middle(sourceToken, sourceAt);
  const aside = (size) => Math.round((Math.max(1, numeric(size, 1)) * pixelSize) / 8);
  const from = VANTAGES.map(([x, y]) => ({ x: center.x + x * aside(sourceToken.width), y: center.y + y * aside(sourceToken.height) }));

  let to = [middle(creatureToken, creatureAt)];
  if (scene.grid?.isSquare !== false) {
    const source = occupied(sourceToken, sourceAt, metrics);
    const creature = occupied(creatureToken, creatureAt, metrics);
    // The aura's squares are laid out from its owner, on the grid or not.
    const touched = (axis) => {
      const [origin] = source[axis];
      const squares = [];
      for (let square = Math.floor(creature[axis][0] - origin + 1e-6); square < creature[axis][1] - origin - 1e-6; square += 1) squares.push(origin + square);
      return squares;
    };
    const height = squaresApart(source.z, creature.z);
    const inArea = (x, y) => squaresCounted([squaresApart(source.x, [x, x + 1]), squaresApart(source.y, [y, y + 1]), height], false) * sceneDistance <= feet;
    to = touched("x").flatMap((x) => touched("y").filter((y) => inArea(x, y)).map((y) => ({ x: (x + 0.5) * pixelSize, y: (y + 0.5) * pixelSize })));
  }
  // Seen areas rather than lines: a line that only touches the end of a wall counts as stopped by it,
  // and the system lights that square.
  const radius = feet * metrics.pixelsPerFoot + (Math.max(1, numeric(sourceToken.width, 1)) * pixelSize) / 2;
  return to.length > 0 && from.some((point) => {
    const seen = backend.create(point, { type: sense, level, radius });
    return to.some((square) => seen.contains(square.x, square.y));
  });
}

// Every square-sized stop along the path, so a long straight drag or climb is checked square by square.
function pathStops(path, { pixelSize, sceneDistance }) {
  const stops = [];
  for (let index = 0; index < path.length; index += 1) {
    const point = path[index];
    if (index > 0) {
      const previous = path[index - 1];
      const climb = Math.abs(numeric(point.elevation, 0) - numeric(previous.elevation, 0)) / sceneDistance;
      const steps = Math.max(1, Math.round(Math.max(Math.abs(point.x - previous.x) / pixelSize, Math.abs(point.y - previous.y) / pixelSize, climb)));
      for (let step = 1; step < steps; step += 1) {
        const between = (key) => previous[key] + ((point[key] - previous[key]) * step) / steps;
        stops.push({ x: between("x"), y: between("y"), elevation: between("elevation") });
      }
    }
    stops.push({ x: point.x, y: point.y, elevation: point.elevation });
  }
  return stops;
}

/**
 * Whether the mover came into range of the other token: it started beyond `feet` and stood within
 * it at some later stop. Walking through counts; moving about inside, or starting inside, does not.
 * `reaches(stop)` may rule out a stop that is near enough (a wall between them): stepping out from
 * behind it is then coming into range.
 */
export function pathEntersWithin(moverToken, path, otherToken, feet, reaches = () => true) {
  if (!moverToken || !otherToken || !Array.isArray(path) || path.length < 2) return false;
  const inside = (stop) => feetBetween(moverToken, otherToken, { positionA: stop }) <= feet && reaches(stop);
  const [start, ...later] = pathStops(path, sceneMetrics(moverToken.parent ?? otherToken.parent));
  return !inside(start) && later.some(inside);
}

/**
 * Whether the mover left a square inside the reactor's reach: it stood within reach at some stop
 * other than its last. Walking up to a creature provokes nothing; walking away or past it does.
 * `range`: the feet are a plain distance ("moves within 30 feet"), not a reach.
 */
export function pathPassesWithin(moverToken, path, reactorToken, reachFeet, { range = false } = {}) {
  if (!moverToken || !reactorToken || !Array.isArray(path) || path.length < 2) return false;
  const stops = pathStops(path, sceneMetrics(moverToken.parent ?? reactorToken.parent));
  return stops.slice(0, -1).some((stop) => feetBetween(moverToken, reactorToken, { positionA: stop, reachFeet: range ? null : reachFeet }) <= reachFeet);
}
