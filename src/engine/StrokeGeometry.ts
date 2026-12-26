import { getStroke, type StrokeOptions } from 'perfect-freehand';
import type { RawPoint } from '../types/sketch';

export interface CalligraphicOptions {
  size: number;
  thinning?: number;
  taperStart?: number;
  taperEnd?: number;
  simulatePressure?: boolean;
}

/**
 * Light distance-weighted smoothing to eliminate raw mouse/trackpad jaggedness
 * while preserving crisp fine-liner corners and quick expressive flicks.
 */
export function smoothInputPoints(points: RawPoint[]): RawPoint[] {
  if (points.length <= 2) return points.slice();

  const filtered: RawPoint[] = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const prev = filtered[filtered.length - 1];
    const curr = points[i];
    if (Math.hypot(curr.x - prev.x, curr.y - prev.y) >= 1.2) {
      filtered.push(curr);
    }
  }
  filtered.push(points[points.length - 1]);

  if (filtered.length <= 2) return filtered;

  const smoothed: RawPoint[] = [filtered[0]];
  for (let i = 1; i < filtered.length - 1; i++) {
    const a = filtered[i - 1];
    const b = filtered[i];
    const c = filtered[i + 1];
    smoothed.push({
      x: a.x * 0.2 + b.x * 0.6 + c.x * 0.2,
      y: a.y * 0.2 + b.y * 0.6 + c.y * 0.2,
      pressure: b.pressure,
    });
  }
  smoothed.push(filtered[filtered.length - 1]);
  return smoothed;
}

/**
 * Generates a crisp, sleek fine-liner ink polygon using perfect-freehand.
 */
export function buildStrokeOutline(
  points: RawPoint[],
  opts: CalligraphicOptions
): number[][] {
  if (points.length === 0) return [];

  const inputPoints =
    points.length === 1
      ? [
          [points[0].x, points[0].y, points[0].pressure ?? 0.52],
          [points[0].x + 0.4, points[0].y + 0.4, points[0].pressure ?? 0.52],
        ]
      : points.map((p) => [p.x, p.y, p.pressure ?? 0.5]);

  const strokeOpts: StrokeOptions = {
    size: opts.size,
    thinning: opts.thinning ?? 0.34,
    smoothing: 0.58,
    streamline: 0.46,
    simulatePressure: opts.simulatePressure ?? true,
    easing: (t) => Math.sin((t * Math.PI) / 2),
    start: {
      taper: opts.taperStart ?? 5,
      cap: true,
    },
    end: {
      taper: opts.taperEnd ?? 7,
      cap: true,
    },
  };

  return getStroke(inputPoints, strokeOpts);
}

/**
 * Converts a perfect-freehand polygon into a smooth closed SVG path string,
 * optionally translated by (-offsetX, -offsetY) into local body coordinates.
 */
export function outlineToSvgPathData(
  outline: number[][],
  offsetX = 0,
  offsetY = 0
): string {
  const len = outline.length;
  if (len === 0) return '';
  if (len < 3) {
    const [x, y] = outline[0];
    return `M ${(x - offsetX).toFixed(2)} ${(y - offsetY).toFixed(2)} Z`;
  }

  let a = outline[0];
  let b = outline[1];
  const parts: string[] = [
    `M ${(a[0] - offsetX).toFixed(2)} ${(a[1] - offsetY).toFixed(2)}`,
    `Q ${(a[0] - offsetX).toFixed(2)} ${(a[1] - offsetY).toFixed(2)} ${(((a[0] + b[0]) * 0.5) - offsetX).toFixed(2)} ${(((a[1] + b[1]) * 0.5) - offsetY).toFixed(2)}`,
  ];

  for (let i = 1; i < len - 1; i++) {
    a = outline[i];
    b = outline[i + 1];
    const ax = a[0] - offsetX;
    const ay = a[1] - offsetY;
    const mx = (a[0] + b[0]) * 0.5 - offsetX;
    const my = (a[1] + b[1]) * 0.5 - offsetY;
    parts.push(`Q ${ax.toFixed(2)} ${ay.toFixed(2)} ${mx.toFixed(2)} ${my.toFixed(2)}`);
  }

  const last = outline[len - 1];
  const first = outline[0];
  parts.push(
    `Q ${(last[0] - offsetX).toFixed(2)} ${(last[1] - offsetY).toFixed(2)} ${(((last[0] + first[0]) * 0.5) - offsetX).toFixed(2)} ${(((last[1] + first[1]) * 0.5) - offsetY).toFixed(2)} Z`
  );

  return parts.join(' ');
}

export function buildStrokePath2D(
  points: RawPoint[],
  opts: CalligraphicOptions,
  offsetX = 0,
  offsetY = 0
): Path2D | null {
  if (typeof Path2D === 'undefined') return null;
  const outline = buildStrokeOutline(points, opts);
  if (outline.length === 0) return null;
  return new Path2D(outlineToSvgPathData(outline, offsetX, offsetY));
}

/**
 * Builds a clean closed fill Path2D from polygon contour points in local coordinates.
 */
export function buildClosedFillPath2D(
  points: RawPoint[],
  offsetX = 0,
  offsetY = 0
): Path2D | null {
  if (typeof Path2D === 'undefined' || points.length < 3) return null;
  const p = new Path2D();
  p.moveTo(points[0].x - offsetX, points[0].y - offsetY);
  for (let i = 1; i < points.length; i++) {
    p.lineTo(points[i].x - offsetX, points[i].y - offsetY);
  }
  p.closePath();
  return p;
}

function pointSegmentDistance(p: RawPoint, a: RawPoint, b: RawPoint): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/**
 * Ramer-Douglas-Peucker simplification for stable capsule-chain physics colliders.
 */
export function simplifyRDP(points: RawPoint[], epsilon = 5): RawPoint[] {
  if (points.length <= 2) return points.slice();

  let maxDist = 0;
  let maxIndex = 0;
  const start = points[0];
  const end = points[points.length - 1];

  for (let i = 1; i < points.length - 1; i++) {
    const d = pointSegmentDistance(points[i], start, end);
    if (d > maxDist) {
      maxDist = d;
      maxIndex = i;
    }
  }

  if (maxDist > epsilon) {
    const left = simplifyRDP(points.slice(0, maxIndex + 1), epsilon);
    const right = simplifyRDP(points.slice(maxIndex), epsilon);
    return [...left.slice(0, -1), ...right];
  }
  return [start, end];
}

/**
 * Resamples a simplified polyline so capsule segments stay well-proportioned
 * and bounded to at most maxSegments parts per stroke piece.
 */
export function preparePhysicsPolyline(
  points: RawPoint[],
  epsilon = 5.5,
  maxSegments = 18
): RawPoint[] {
  if (points.length <= 1) return points.slice();

  const simplified = simplifyRDP(points, epsilon);
  if (simplified.length <= 2) return simplified;
  if (simplified.length - 1 <= maxSegments) return simplified;

  const cumLen: number[] = [0];
  for (let i = 1; i < simplified.length; i++) {
    cumLen.push(
      cumLen[i - 1] +
        Math.hypot(
          simplified[i].x - simplified[i - 1].x,
          simplified[i].y - simplified[i - 1].y
        )
    );
  }
  const totalLen = cumLen[cumLen.length - 1];
  if (totalLen < 1e-3) return [simplified[0]];

  const resampled: RawPoint[] = [simplified[0]];
  let cursor = 1;
  for (let s = 1; s < maxSegments; s++) {
    const target = (totalLen * s) / maxSegments;
    while (cursor < cumLen.length - 1 && cumLen[cursor] < target) {
      cursor++;
    }
    const prevLen = cumLen[cursor - 1];
    const segLen = cumLen[cursor] - prevLen || 1;
    const ratio = (target - prevLen) / segLen;
    const a = simplified[cursor - 1];
    const b = simplified[cursor];
    resampled.push({
      x: a.x + (b.x - a.x) * ratio,
      y: a.y + (b.y - a.y) * ratio,
    });
  }
  resampled.push(simplified[simplified.length - 1]);
  return resampled;
}

/**
 * Arc-length-parameterized progressive slicing for silky smooth live intro drawing.
 */
export function slicePointsByArcProgress(
  points: RawPoint[],
  progress: number
): { sliced: RawPoint[]; tip: RawPoint | null } {
  if (points.length === 0 || progress <= 0) {
    return { sliced: [], tip: null };
  }
  if (progress >= 1 || points.length === 1) {
    return { sliced: points, tip: points[points.length - 1] };
  }

  const cumLen: number[] = [0];
  for (let i = 1; i < points.length; i++) {
    cumLen.push(
      cumLen[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y)
    );
  }
  const totalLen = cumLen[cumLen.length - 1];
  if (totalLen < 1e-3) {
    return { sliced: [points[0]], tip: points[0] };
  }

  const target = totalLen * progress;
  const sliced: RawPoint[] = [points[0]];

  for (let i = 1; i < points.length; i++) {
    if (cumLen[i] <= target) {
      sliced.push(points[i]);
    } else {
      const prevLen = cumLen[i - 1];
      const segLen = cumLen[i] - prevLen || 1;
      const ratio = Math.max(0, Math.min(1, (target - prevLen) / segLen));
      const a = points[i - 1];
      const b = points[i];
      const tip: RawPoint = {
        x: a.x + (b.x - a.x) * ratio,
        y: a.y + (b.y - a.y) * ratio,
        pressure:
          a.pressure !== undefined && b.pressure !== undefined
            ? a.pressure + (b.pressure - a.pressure) * ratio
            : 0.48,
      };
      sliced.push(tip);
      return { sliced, tip };
    }
  }

  return { sliced, tip: sliced[sliced.length - 1] };
}
