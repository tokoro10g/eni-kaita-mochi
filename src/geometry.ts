import type { Vec2 } from './types';

export function dist(a: Vec2, b: Vec2): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

/**
 * Segment-segment intersection check (excluding adjacent segments).
 * Returns intersection point if segments (p1,p2) and (p3,p4) properly cross.
 */
export function segmentIntersection(
  p1: Vec2,
  p2: Vec2,
  p3: Vec2,
  p4: Vec2
): Vec2 | null {
  const d1x = p2.x - p1.x;
  const d1y = p2.y - p1.y;
  const d2x = p4.x - p3.x;
  const d2y = p4.y - p3.y;

  const denom = d1x * d2y - d1y * d2x;
  if (Math.abs(denom) < 1e-6) return null;

  const dx = p3.x - p1.x;
  const dy = p3.y - p1.y;

  const t = (dx * d2y - dy * d2x) / denom;
  const u = (dx * d1y - dy * d1x) / denom;

  if (t >= 0 && t <= 1 && u >= 0 && u <= 1) {
    return {
      x: p1.x + t * d1x,
      y: p1.y + t * d1y,
    };
  }
  return null;
}

/**
 * Checks if the newest segment (points[n-2] -> points[n-1]) intersects any earlier segment.
 * If so, returns the closed loop polygon and the remaining tail start point.
 */
export function findSelfIntersectionLoop(points: Vec2[]): {
  loop: Vec2[];
  intersection: Vec2;
} | null {
  const n = points.length;
  if (n < 5) return null;

  const a = points[n - 2];
  const b = points[n - 1];

  // Skip the 2 immediately preceding segments to avoid false positives at sharp corners
  for (let i = 0; i < n - 4; i++) {
    const hit = segmentIntersection(points[i], points[i + 1], a, b);
    if (hit) {
      const loop: Vec2[] = [hit, ...points.slice(i + 1, n - 1)];
      if (loop.length >= 4) {
        return { loop, intersection: hit };
      }
    }
  }
  return null;
}

/**
 * Shoelace formula for polygon area (always >= 0) and centroid.
 */
export function computePolygonMetrics(points: Vec2[]): {
  area: number;
  perimeter: number;
  centroid: Vec2;
  width: number;
  height: number;
  irregularity: number;
} {
  const n = points.length;
  if (n < 3) {
    return {
      area: 0,
      perimeter: 0,
      centroid: points[0] ?? { x: 0, y: 0 },
      width: 0,
      height: 0,
      irregularity: 1,
    };
  }

  let signedArea = 0;
  let cx = 0;
  let cy = 0;
  let perimeter = 0;

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (let i = 0; i < n; i++) {
    const p0 = points[i];
    const p1 = points[(i + 1) % n];

    if (p0.x < minX) minX = p0.x;
    if (p0.x > maxX) maxX = p0.x;
    if (p0.y < minY) minY = p0.y;
    if (p0.y > maxY) maxY = p0.y;

    const cross = p0.x * p1.y - p1.x * p0.y;
    signedArea += cross;
    cx += (p0.x + p1.x) * cross;
    cy += (p0.y + p1.y) * cross;
    perimeter += dist(p0, p1);
  }

  signedArea *= 0.5;
  const area = Math.abs(signedArea);

  let centroid: Vec2;
  if (Math.abs(signedArea) > 1e-3) {
    centroid = {
      x: cx / (6 * signedArea),
      y: cy / (6 * signedArea),
    };
  } else {
    centroid = {
      x: (minX + maxX) * 0.5,
      y: (minY + maxY) * 0.5,
    };
  }

  // Isoperimetric quotient: 4 * pi * A / P^2 (1.0 for circle, smaller for irregular shapes)
  // Irregularity = P^2 / (4 * pi * A) >= 1.0
  const irregularity =
    area > 1e-2 ? Math.max(1.0, (perimeter * perimeter) / (4 * Math.PI * area)) : 3.0;

  return {
    area,
    perimeter,
    centroid,
    width: maxX - minX,
    height: maxY - minY,
    irregularity: Math.min(irregularity, 6.0),
  };
}
