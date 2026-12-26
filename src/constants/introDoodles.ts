import type {
  AuthoredStrokePiece,
  HeroLayoutMetrics,
  IntroDoodleSpec,
  RawPoint,
} from '../types/sketch';
import { INK_HEX } from './palette';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function wobble(t: number, seed: number, amp = 0.3): number {
  return (
    Math.sin(t * 19.7 + seed * 4.3) * amp * 0.65 +
    Math.cos(t * 11.3 + seed * 8.1) * amp * 0.35
  );
}

function sampleSegment(
  a: [number, number],
  b: [number, number],
  steps = 8,
  seed = 1,
  bow = 0,
  wobbleAmp = 0.24
): RawPoint[] {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const pts: RawPoint[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const arc = Math.sin(t * Math.PI) * bow;
    pts.push({
      x: a[0] + dx * t + nx * arc + wobble(t, seed, wobbleAmp),
      y: a[1] + dy * t + ny * arc + wobble(t, seed + 1.7, wobbleAmp),
      pressure: 0.48 + 0.1 * Math.sin(t * Math.PI),
    });
  }
  return pts;
}

function samplePolygon(
  verts: Array<[number, number]>,
  closed = true,
  stepsPerEdge = 5,
  seed = 1,
  wobbleAmp = 0.22
): RawPoint[] {
  const pts: RawPoint[] = [];
  const count = closed ? verts.length : verts.length - 1;
  for (let i = 0; i < count; i++) {
    const a = verts[i];
    const b = verts[(i + 1) % verts.length];
    const seg = sampleSegment(a, b, stepsPerEdge, seed + i * 0.7, 0, wobbleAmp);
    if (i === 0) pts.push(...seg);
    else pts.push(...seg.slice(1));
  }
  return pts;
}

function sampleEllipse(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  steps = 28,
  seed = 1,
  startAngle = 0,
  endAngle = Math.PI * 2,
  wobbleAmp = 0.25
): RawPoint[] {
  const pts: RawPoint[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const a = startAngle + (endAngle - startAngle) * t;
    pts.push({
      x: cx + Math.cos(a) * rx + wobble(t, seed, wobbleAmp),
      y: cy + Math.sin(a) * ry + wobble(t, seed + 2.1, wobbleAmp),
      pressure: 0.5,
    });
  }
  return pts;
}

function sampleRoundedRect(
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  seed = 1
): RawPoint[] {
  const cr = Math.min(r, w * 0.45, h * 0.45);
  const corners: Array<{ cx: number; cy: number; a0: number; a1: number }> = [
    { cx: x + w - cr, cy: y + cr, a0: -Math.PI / 2, a1: 0 },
    { cx: x + w - cr, cy: y + h - cr, a0: 0, a1: Math.PI / 2 },
    { cx: x + cr, cy: y + h - cr, a0: Math.PI / 2, a1: Math.PI },
    { cx: x + cr, cy: y + cr, a0: Math.PI, a1: Math.PI * 1.5 },
  ];
  const pts: RawPoint[] = [];
  for (let c = 0; c < corners.length; c++) {
    const corner = corners[c];
    for (let i = 0; i <= 4; i++) {
      const t = i / 4;
      const a = corner.a0 + (corner.a1 - corner.a0) * t;
      pts.push({
        x: corner.cx + Math.cos(a) * cr + wobble(t + c, seed, 0.2),
        y: corner.cy + Math.sin(a) * cr + wobble(t + c, seed + 3.1, 0.2),
        pressure: 0.5,
      });
    }
  }
  pts.push({ ...pts[0] });
  return pts;
}

function sampleCubic(
  p0: [number, number],
  p1: [number, number],
  p2: [number, number],
  p3: [number, number],
  steps = 16,
  seed = 1,
  wobbleAmp = 0.24
): RawPoint[] {
  const pts: RawPoint[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    pts.push({
      x:
        u * u * u * p0[0] +
        3 * u * u * t * p1[0] +
        3 * u * t * t * p2[0] +
        t * t * t * p3[0] +
        wobble(t, seed, wobbleAmp),
      y:
        u * u * u * p0[1] +
        3 * u * u * t * p1[1] +
        3 * u * t * t * p2[1] +
        t * t * t * p3[1] +
        wobble(t, seed + 2.3, wobbleAmp),
      pressure: 0.46 + 0.12 * Math.sin(t * Math.PI),
    });
  }
  return pts;
}

/**
 * Scales character geometry ~1.45x larger while keeping line stroke widths
 * slim and crisp (fine-liner pen thickness, never chunky).
 */
function transformPiece(
  piece: AuthoredStrokePiece,
  cx: number,
  cy: number,
  geomScale: number,
  rotRad = 0
): AuthoredStrokePiece {
  const cos = Math.cos(rotRad);
  const sin = Math.sin(rotRad);
  const strokeScale = clamp(Math.pow(geomScale, 0.42), 0.88, 1.18);
  return {
    ...piece,
    size: piece.size * strokeScale,
    points: piece.points.map((p) => ({
      x: cx + (p.x * cos - p.y * sin) * geomScale,
      y: cy + (p.x * sin + p.y * cos) * geomScale,
      pressure: p.pressure,
    })),
  };
}

/**
 * Enlarged (~1.42x) fine-liner classic cartoon cast framing the FREE / HAND centerpiece:
 * Rick Sanchez, Morty Smith, Swirling Portal, Pickle Rick, Mickey Mouse, Scooby-Doo,
 * Phineas & Ferb, Pac-Man (live chomping!), Pinky Ghost, Tom, Jerry, and Mr. Meeseeks.
 */
export function generateIntroDoodles(metrics: HeroLayoutMetrics): IntroDoodleSpec[] {
  const { width, height } = metrics;
  const compact = width < 1040 || height < 680;
  const baseScale = clamp(Math.min(width / 1440, height / 900), 0.72, 1.12);
  const s = baseScale * 1.52; // Slightly larger silhouettes with crisp thin fine-liner strokes!

  const specs: IntroDoodleSpec[] = [];

  // 1. RICK SANCHEZ (Top-Left)
  {
    const cx = clamp(width * 0.095, 92, 165);
    const cy = clamp(height * 0.21, 145, 215);
    const raw: AuthoredStrokePiece[] = [];

    const hairVerts: Array<[number, number]> = [
      [-17, 6],
      [-35, 14],
      [-23, -2],
      [-41, -14],
      [-21, -16],
      [-29, -37],
      [-10, -25],
      [0, -45],
      [10, -25],
      [29, -37],
      [21, -16],
      [41, -14],
      [23, -2],
      [35, 14],
      [17, 6],
    ];
    raw.push(
      {
        points: samplePolygon(hairVerts, true, 4, 1.1, 0.24),
        color: INK_HEX.jet,
        fillColor: '#BAE6FD',
        closed: true,
        size: 2.05,
        thinning: 0.24,
        taperStart: 0,
        taperEnd: 0,
      },
      {
        points: sampleEllipse(0, 7, 16.5, 23, 30, 1.2, 0, Math.PI * 2, 0.22),
        color: INK_HEX.jet,
        fillColor: '#FEF3C7',
        closed: true,
        size: 2.0,
        thinning: 0.22,
        taperStart: 0,
        taperEnd: 0,
      },
      {
        points: sampleEllipse(-16.5, 7, 3.2, 4.8, 12, 1.3, Math.PI * 0.45, Math.PI * 1.55, 0.14),
        color: INK_HEX.jet,
        size: 1.75,
        thinning: 0.18,
        taperStart: 1,
        taperEnd: 1,
        detailOnly: true,
      },
      {
        points: sampleEllipse(16.5, 7, 3.2, 4.8, 12, 1.4, -Math.PI * 0.55, Math.PI * 0.55, 0.14),
        color: INK_HEX.jet,
        size: 1.75,
        thinning: 0.18,
        taperStart: 1,
        taperEnd: 1,
        detailOnly: true,
      },
      {
        points: sampleRoundedRect(-12, -8, 24, 4.2, 2, 1.5),
        color: INK_HEX.jet,
        fillColor: '#7DD3FC',
        closed: true,
        size: 1.55,
        thinning: 0.18,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleEllipse(-6.4, 2, 5.8, 6.2, 20, 1.6, 0, Math.PI * 2, 0.12),
        color: INK_HEX.jet,
        fillColor: INK_HEX.white,
        closed: true,
        size: 1.65,
        thinning: 0.18,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleEllipse(6.4, 2, 5.8, 6.2, 20, 1.7, 0, Math.PI * 2, 0.12),
        color: INK_HEX.jet,
        fillColor: INK_HEX.white,
        closed: true,
        size: 1.65,
        thinning: 0.18,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleSegment([-7.5, 2], [-5.2, 2], 4, 1.8, 0, 0.08),
        color: INK_HEX.jet,
        size: 2.0,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleSegment([-6.4, 0.9], [-6.4, 3.2], 4, 1.9, 0, 0.08),
        color: INK_HEX.jet,
        size: 2.0,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleSegment([5.3, 2], [7.6, 2], 4, 2.0, 0, 0.08),
        color: INK_HEX.jet,
        size: 2.0,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleSegment([6.4, 0.9], [6.4, 3.2], 4, 2.1, 0, 0.08),
        color: INK_HEX.jet,
        size: 2.0,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleSegment([-10, 10], [-3.5, 9.8], 5, 2.2, 1.2, 0.1),
        color: INK_HEX.jet,
        size: 1.3,
        thinning: 0.2,
        taperStart: 1,
        taperEnd: 1,
        detailOnly: true,
      },
      {
        points: sampleSegment([3.5, 9.8], [10, 10], 5, 2.3, 1.2, 0.1),
        color: INK_HEX.jet,
        size: 1.3,
        thinning: 0.2,
        taperStart: 1,
        taperEnd: 1,
        detailOnly: true,
      },
      {
        points: sampleCubic([0, 6], [2.8, 12], [2.4, 15], [-1.8, 14.5], 10, 2.4, 0.1),
        color: INK_HEX.jet,
        size: 1.55,
        thinning: 0.2,
        taperStart: 1,
        taperEnd: 1,
        detailOnly: true,
      },
      {
        points: sampleSegment([-7.5, 20], [8, 19], 8, 2.5, -1.2, 0.12),
        color: INK_HEX.jet,
        size: 1.65,
        thinning: 0.2,
        taperStart: 1,
        taperEnd: 1,
        detailOnly: true,
      },
      {
        points: samplePolygon(
          [
            [2.5, 19.6],
            [6.2, 19.3],
            [7.0, 25.5],
            [4.5, 27.5],
            [2.2, 24.5],
          ],
          true,
          3,
          2.6,
          0.12
        ),
        color: INK_HEX.portal,
        fillColor: '#A3E635',
        closed: true,
        size: 1.3,
        thinning: 0.14,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      }
    );

    specs.push({
      id: 'intro-rick',
      animKind: 'rick',
      startDelay: 160,
      duration: 680,
      pieces: raw.map((p) => transformPiece(p, cx, cy, s, -0.05)),
    });
  }

  // 2. MORTY SMITH (Upper-Left beside Rick)
  if (!compact) {
    const cx = clamp(width * 0.215, 225, 330);
    const cy = clamp(height * 0.215, 148, 218);
    const raw: AuthoredStrokePiece[] = [];

    // Round puffy brown hair helmet
    const mortyHair: RawPoint[] = [];
    for (let i = 0; i <= 32; i++) {
      const t = i / 32;
      const a = Math.PI * 0.92 + t * Math.PI * 1.16;
      const bump = 1 + 0.05 * Math.sin(t * Math.PI * 9);
      mortyHair.push({
        x: Math.cos(a) * 23.5 * bump,
        y: -2 + Math.sin(a) * 22.5 * bump,
        pressure: 0.5,
      });
    }
    // Close hairline across forehead with slight scallop
    const hairline = sampleCubic([21, -3], [10, -10], [-10, -10], [-21, -3], 10, 2.7, 0.18);
    raw.push(
      // Yellow t-shirt neck collar peek
      {
        points: samplePolygon(
          [
            [-14, 21],
            [14, 21],
            [18, 30],
            [-18, 30],
          ],
          true,
          3,
          2.75,
          0.15
        ),
        color: INK_HEX.jet,
        fillColor: '#FACC15',
        closed: true,
        size: 1.85,
        thinning: 0.2,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      // Round Morty head
      {
        points: sampleEllipse(0, 4, 20.5, 20, 30, 2.8, 0, Math.PI * 2, 0.2),
        color: INK_HEX.jet,
        fillColor: '#FEF3C7',
        closed: true,
        size: 2.0,
        thinning: 0.22,
        taperStart: 0,
        taperEnd: 0,
      },
      // Brown hair cap on top
      {
        points: [...mortyHair, ...hairline.slice(1)],
        color: INK_HEX.jet,
        fillColor: '#92400E',
        closed: true,
        size: 2.0,
        thinning: 0.22,
        taperStart: 0,
        taperEnd: 0,
      },
      // Little ears
      {
        points: sampleEllipse(-20.5, 5, 3, 4.2, 10, 2.85, Math.PI * 0.45, Math.PI * 1.55, 0.12),
        color: INK_HEX.jet,
        size: 1.7,
        thinning: 0.16,
        taperStart: 1,
        taperEnd: 1,
        detailOnly: true,
      },
      {
        points: sampleEllipse(20.5, 5, 3, 4.2, 10, 2.86, -Math.PI * 0.55, Math.PI * 0.55, 0.12),
        color: INK_HEX.jet,
        size: 1.7,
        thinning: 0.16,
        taperStart: 1,
        taperEnd: 1,
        detailOnly: true,
      },
      // Worried angled brows
      {
        points: sampleSegment([-11, -5.5], [-4, -7.8], 5, 2.9, 0.6, 0.1),
        color: INK_HEX.jet,
        size: 1.5,
        thinning: 0.18,
        taperStart: 1,
        taperEnd: 1,
        detailOnly: true,
      },
      {
        points: sampleSegment([4, -7.8], [11, -5.5], 5, 2.91, 0.6, 0.1),
        color: INK_HEX.jet,
        size: 1.5,
        thinning: 0.18,
        taperStart: 1,
        taperEnd: 1,
        detailOnly: true,
      },
      // Huge wide anxious white eyes
      {
        points: sampleEllipse(-7, 1.5, 6.2, 6.5, 20, 2.92, 0, Math.PI * 2, 0.12),
        color: INK_HEX.jet,
        fillColor: INK_HEX.white,
        closed: true,
        size: 1.65,
        thinning: 0.16,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleEllipse(7, 1.5, 6.2, 6.5, 20, 2.93, 0, Math.PI * 2, 0.12),
        color: INK_HEX.jet,
        fillColor: INK_HEX.white,
        closed: true,
        size: 1.65,
        thinning: 0.16,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      // Tiny squiggly Morty pupils
      {
        points: sampleEllipse(-6.8, 1.5, 1.5, 1.5, 8, 2.94, 0, Math.PI * 2, 0.05),
        color: INK_HEX.jet,
        fillColor: INK_HEX.jet,
        closed: true,
        size: 1.4,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleEllipse(6.8, 1.5, 1.5, 1.5, 8, 2.95, 0, Math.PI * 2, 0.05),
        color: INK_HEX.jet,
        fillColor: INK_HEX.jet,
        closed: true,
        size: 1.4,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      // Tiny curved button nose
      {
        points: sampleCubic([0, 6.5], [2, 8.5], [1.5, 10], [-1.2, 9.8], 7, 2.96, 0.08),
        color: INK_HEX.jet,
        size: 1.4,
        thinning: 0.16,
        taperStart: 1,
        taperEnd: 1,
        detailOnly: true,
      },
      // Classic nervous Morty wavy 'ω' mouth
      {
        points: [
          ...sampleCubic([-6, 15.5], [-3.5, 12.8], [-1, 13.5], [0, 15.6], 7, 2.97, 0.08),
          ...sampleCubic([0, 15.6], [1, 13.5], [3.5, 12.8], [6, 15.5], 7, 2.98, 0.08).slice(1),
        ],
        color: INK_HEX.jet,
        size: 1.6,
        thinning: 0.18,
        taperStart: 1,
        taperEnd: 1,
        detailOnly: true,
      }
    );

    specs.push({
      id: 'intro-morty',
      animKind: 'morty',
      startDelay: 390,
      duration: 620,
      pieces: raw.map((p) => transformPiece(p, cx, cy, s * 0.94, 0.05)),
    });
  }

  // 3. SWIRLING INTERDIMENSIONAL PORTAL (Upper-Left-Inner)
  {
    const cx = compact ? clamp(width * 0.25, 200, 290) : clamp(width * 0.325, 360, 470);
    const cy = clamp(height * 0.175, 125, 185);
    const raw: AuthoredStrokePiece[] = [];

    const outerPts: RawPoint[] = [];
    for (let i = 0; i <= 40; i++) {
      const t = i / 40;
      const a = t * Math.PI * 2;
      const bump = 1 + 0.08 * Math.sin(a * 7 + 0.6) + 0.05 * Math.cos(a * 5);
      outerPts.push({ x: Math.cos(a) * 23 * bump, y: Math.sin(a) * 30 * bump, pressure: 0.5 });
    }
    const innerPts: RawPoint[] = [];
    for (let i = 0; i <= 32; i++) {
      const t = i / 32;
      const a = t * Math.PI * 2;
      const bump = 1 + 0.09 * Math.cos(a * 5 - 0.5);
      innerPts.push({ x: Math.cos(a) * 14 * bump, y: Math.sin(a) * 19 * bump, pressure: 0.5 });
    }
    const spiralPts: RawPoint[] = [];
    for (let i = 0; i <= 42; i++) {
      const t = i / 42;
      const a = t * Math.PI * 4.4;
      const r = 1.5 + t * 16.5;
      spiralPts.push({
        x: Math.cos(a) * r * 0.82,
        y: Math.sin(a) * r * 1.1,
        pressure: 0.45 + 0.15 * Math.sin(t * Math.PI),
      });
    }

    raw.push(
      {
        points: outerPts,
        color: INK_HEX.portal,
        fillColor: '#4ADE80',
        closed: true,
        size: 2.1,
        thinning: 0.24,
        taperStart: 0,
        taperEnd: 0,
      },
      {
        points: innerPts,
        color: '#15803D',
        fillColor: '#D9F99D',
        closed: true,
        size: 1.65,
        thinning: 0.22,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: spiralPts,
        color: '#166534',
        size: 1.65,
        thinning: 0.26,
        taperStart: 2,
        taperEnd: 4,
        detailOnly: true,
        partRole: 'portal-spiral',
      }
    );

    const drops: Array<[number, number, number]> = [
      [-27, -22, 2.3],
      [26, -16, 2.0],
      [25, 20, 2.2],
    ];
    for (let i = 0; i < drops.length; i++) {
      const [dx, dy, dr] = drops[i];
      raw.push({
        points: sampleEllipse(dx, dy, dr, dr, 10, 3 + i, 0, Math.PI * 2, 0.08),
        color: INK_HEX.portal,
        fillColor: '#84CC16',
        closed: true,
        size: 1.35,
        thinning: 0.14,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      });
    }

    specs.push({
      id: 'intro-portal',
      animKind: 'portal',
      startDelay: 640,
      duration: 540,
      pieces: raw.map((p) => transformPiece(p, cx, cy, s * 0.88, 0.12)),
    });
  }

  // 4. PAC-MAN (Top-Right — Live Chomping Jaw!)
  {
    const cx = clamp(width * 0.825, width - 295, width - 210);
    const cy = clamp(height * 0.205, 145, 210);
    const pacR = 23 * s;

    // Structural circle contour for intro progressive draw + clean physics collider
    const pacArc = sampleEllipse(0, 0, 23, 23, 28, 3.1, 0.56, Math.PI * 2 - 0.56, 0.2);
    const pacMouthIn = sampleSegment(
      [pacArc[pacArc.length - 1].x, pacArc[pacArc.length - 1].y],
      [1, 0],
      6,
      3.2,
      0,
      0.12
    );
    const pacMouthOut = sampleSegment([1, 0], [pacArc[0].x, pacArc[0].y], 6, 3.3, 0, 0.12);

    const raw: AuthoredStrokePiece[] = [
      {
        points: [...pacArc, ...pacMouthIn.slice(1), ...pacMouthOut.slice(1)],
        color: INK_HEX.jet,
        fillColor: '#FACC15',
        closed: true,
        size: 2.1,
        thinning: 0.22,
        taperStart: 0,
        taperEnd: 0,
      },
      {
        points: sampleEllipse(2, -10.5, 2.4, 2.4, 10, 3.4, 0, Math.PI * 2, 0.06),
        color: INK_HEX.jet,
        fillColor: INK_HEX.jet,
        closed: true,
        size: 1.5,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
    ];

    specs.push({
      id: 'intro-pacman',
      animKind: 'pacman',
      proceduralRadius: pacR,
      spawnX: cx,
      spawnY: cy,
      startDelay: 820,
      duration: 560,
      pieces: raw.map((p) => transformPiece(p, cx, cy, s, 0)),
    });
  }

  // 5. PINKY ARCADE GHOST (Top-Right beside Pac-Man — Independent Body!)
  {
    const cx = clamp(width * 0.918, width - 145, width - 85);
    const cy = clamp(height * 0.205, 145, 210);
    const gr = 20;
    const ghostTop = sampleEllipse(0, -3, gr, gr, 20, 3.9, Math.PI, Math.PI * 2, 0.18);
    const ghostRight = sampleSegment([gr, -3], [gr, 21], 6, 4.0, 0, 0.14);
    const ghostSkirt: RawPoint[] = [];
    for (let i = 0; i <= 24; i++) {
      const t = i / 24;
      ghostSkirt.push({
        x: gr - t * (gr * 2),
        y: 21 - Math.abs(Math.sin(t * Math.PI * 3)) * 6,
        pressure: 0.5,
      });
    }
    const ghostLeft = sampleSegment([-gr, 21], [-gr, -3], 6, 4.1, 0, 0.14);

    const raw: AuthoredStrokePiece[] = [
      {
        points: [...ghostTop, ...ghostRight.slice(1), ...ghostSkirt.slice(1), ...ghostLeft.slice(1)],
        color: INK_HEX.jet,
        fillColor: '#F472B6',
        closed: true,
        size: 2.1,
        thinning: 0.22,
        taperStart: 0,
        taperEnd: 0,
      },
      {
        points: sampleEllipse(-7, -3, 5, 6.2, 16, 4.2, 0, Math.PI * 2, 0.1),
        color: INK_HEX.jet,
        fillColor: INK_HEX.white,
        closed: true,
        size: 1.5,
        thinning: 0.14,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleEllipse(6.5, -3, 5, 6.2, 16, 4.3, 0, Math.PI * 2, 0.1),
        color: INK_HEX.jet,
        fillColor: INK_HEX.white,
        closed: true,
        size: 1.5,
        thinning: 0.14,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleEllipse(-8.8, -2.5, 2.2, 2.5, 10, 4.4, 0, Math.PI * 2, 0.06),
        color: INK_HEX.cyan,
        fillColor: INK_HEX.cyan,
        closed: true,
        size: 1.4,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleEllipse(4.7, -2.5, 2.2, 2.5, 10, 4.5, 0, Math.PI * 2, 0.06),
        color: INK_HEX.cyan,
        fillColor: INK_HEX.cyan,
        closed: true,
        size: 1.4,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
    ];

    specs.push({
      id: 'intro-ghost',
      animKind: 'ghost',
      proceduralRadius: gr * s,
      spawnX: cx,
      spawnY: cy,
      startDelay: 1000,
      duration: 540,
      pieces: raw.map((p) => transformPiece(p, cx, cy, s, 0)),
    });
  }

  // 6. PHINEAS & FERB (Upper-Right-Inner)
  if (!compact) {
    const cx = clamp(width * 0.695, width - 485, width - 385);
    const cy = clamp(height * 0.185, 132, 192);
    const raw: AuthoredStrokePiece[] = [];

    // --- PHINEAS (left: iconic triangle P-head pointing left + spiky red hair) ---
    raw.push(
      // Orange-striped collar
      {
        points: samplePolygon(
          [
            [-28, 22],
            [-10, 22],
            [-6, 31],
            [-32, 31],
          ],
          true,
          3,
          12.0,
          0.14
        ),
        color: INK_HEX.jet,
        fillColor: '#F97316',
        closed: true,
        size: 1.75,
        thinning: 0.18,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      // Spiky bright-red hair burst on top-right of triangle head
      {
        points: samplePolygon(
          [
            [-24, -18],
            [-19, -34],
            [-11, -24],
            [-3, -36],
            [-2, -21],
            [7, -27],
            [-5, -14],
          ],
          true,
          3,
          12.1,
          0.18
        ),
        color: INK_HEX.jet,
        fillColor: '#EF4444',
        closed: true,
        size: 1.9,
        thinning: 0.2,
        taperStart: 0,
        taperEnd: 0,
      },
      // Iconic horizontal triangular head pointing left!
      {
        points: samplePolygon(
          [
            [-50, -3],
            [-12, -21],
            [-9, 23],
            [-26, 23],
            [-31, 9],
          ],
          true,
          5,
          12.2,
          0.2
        ),
        color: INK_HEX.jet,
        fillColor: '#FEF3C7',
        closed: true,
        size: 2.0,
        thinning: 0.22,
        taperStart: 0,
        taperEnd: 0,
      },
      // Phineas big stacked white eyes + pupils + wide joyful smile
      {
        points: sampleEllipse(-27, -11, 5.2, 6.2, 16, 12.3, 0, Math.PI * 2, 0.1),
        color: INK_HEX.jet,
        fillColor: INK_HEX.white,
        closed: true,
        size: 1.55,
        thinning: 0.14,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleEllipse(-18, -9, 5.2, 6.2, 16, 12.4, 0, Math.PI * 2, 0.1),
        color: INK_HEX.jet,
        fillColor: INK_HEX.white,
        closed: true,
        size: 1.55,
        thinning: 0.14,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleEllipse(-28.5, -10.5, 1.5, 1.8, 8, 12.5, 0, Math.PI * 2, 0.05),
        color: '#1D4ED8',
        fillColor: '#1D4ED8',
        closed: true,
        size: 1.3,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleEllipse(-19.5, -8.5, 1.5, 1.8, 8, 12.6, 0, Math.PI * 2, 0.05),
        color: '#1D4ED8',
        fillColor: '#1D4ED8',
        closed: true,
        size: 1.3,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleCubic([-36, 4], [-28, 12], [-18, 11], [-14, 5], 10, 12.7, 0.1),
        color: INK_HEX.jet,
        size: 1.55,
        thinning: 0.18,
        taperStart: 1,
        taperEnd: 1,
        detailOnly: true,
      }
    );

    // --- FERB (right: tall F-shaped rectangular head + sweeping bright-green hair) ---
    raw.push(
      // Purple collar
      {
        points: samplePolygon(
          [
            [20, 22],
            [38, 22],
            [42, 31],
            [16, 31],
          ],
          true,
          3,
          13.0,
          0.14
        ),
        color: INK_HEX.jet,
        fillColor: INK_HEX.violet,
        closed: true,
        size: 1.75,
        thinning: 0.18,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      // Iconic tall F-shaped rectangular head + protruding rectangular nose
      {
        points: samplePolygon(
          [
            [19, -20],
            [38, -20],
            [38, 23],
            [20, 23],
            [20, 4],
            [9, 4],
            [9, -5],
            [19, -5],
          ],
          true,
          4,
          13.1,
          0.18
        ),
        color: INK_HEX.jet,
        fillColor: '#FEF3C7',
        closed: true,
        size: 2.0,
        thinning: 0.22,
        taperStart: 0,
        taperEnd: 0,
      },
      // Wild sweeping bright-green Ferb hair
      {
        points: samplePolygon(
          [
            [8, -21],
            [14, -33],
            [25, -27],
            [32, -37],
            [39, -26],
            [50, -32],
            [45, -18],
            [52, -13],
            [38, -15],
            [18, -17],
          ],
          true,
          3,
          13.2,
          0.2
        ),
        color: INK_HEX.jet,
        fillColor: '#16A34A',
        closed: true,
        size: 1.9,
        thinning: 0.2,
        taperStart: 0,
        taperEnd: 0,
      },
      // Ferb's asymmetric deadpan eyes + calm mouth
      {
        points: sampleEllipse(18.5, -11.5, 4.2, 4.2, 14, 13.3, 0, Math.PI * 2, 0.08),
        color: INK_HEX.jet,
        fillColor: INK_HEX.white,
        closed: true,
        size: 1.45,
        thinning: 0.14,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleEllipse(27.5, -11, 5.4, 5.4, 16, 13.4, 0, Math.PI * 2, 0.08),
        color: INK_HEX.jet,
        fillColor: INK_HEX.white,
        closed: true,
        size: 1.45,
        thinning: 0.14,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleEllipse(17.8, -11.5, 1.3, 1.3, 8, 13.5, 0, Math.PI * 2, 0.04),
        color: INK_HEX.jet,
        fillColor: INK_HEX.jet,
        closed: true,
        size: 1.25,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleEllipse(26.5, -11, 1.5, 1.5, 8, 13.6, 0, Math.PI * 2, 0.04),
        color: INK_HEX.jet,
        fillColor: INK_HEX.jet,
        closed: true,
        size: 1.25,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleSegment([20, 13], [29, 12.5], 5, 13.7, 0.6, 0.08),
        color: INK_HEX.jet,
        size: 1.45,
        thinning: 0.15,
        taperStart: 1,
        taperEnd: 1,
        detailOnly: true,
      }
    );

    specs.push({
      id: 'intro-phineas-ferb',
      animKind: 'phineas-ferb',
      startDelay: 1160,
      duration: 720,
      pieces: raw.map((p) => transformPiece(p, cx, cy, s * 0.95, 0.03)),
    });
  }

  // 7. PICKLE RICK (Mid-Left)
  {
    const cx = clamp(width * 0.09, 86, 150);
    const cy = clamp(height * 0.495, 290, height - 270);
    const raw: AuthoredStrokePiece[] = [];

    const picklePts: RawPoint[] = [];
    for (let i = 0; i <= 44; i++) {
      const t = i / 44;
      const a = t * Math.PI * 2;
      const bump = 1 + 0.065 * Math.sin(a * 9 + 0.4) + 0.04 * Math.cos(a * 5);
      picklePts.push({
        x: Math.cos(a) * 14.5 * bump + Math.sin(a) * Math.sin(a) * 2.5,
        y: Math.sin(a) * 34 * bump,
        pressure: 0.5,
      });
    }
    raw.push(
      {
        points: picklePts,
        color: INK_HEX.jet,
        fillColor: '#84CC16',
        closed: true,
        size: 2.05,
        thinning: 0.22,
        taperStart: 0,
        taperEnd: 0,
      },
      {
        points: samplePolygon(
          [
            [-10.5, -16],
            [0, -12.5],
            [10.5, -16],
            [10.5, -12.2],
            [0, -9.2],
            [-10.5, -12.2],
          ],
          true,
          3,
          5.1,
          0.12
        ),
        color: INK_HEX.jet,
        fillColor: '#7DD3FC',
        closed: true,
        size: 1.5,
        thinning: 0.14,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleEllipse(-5.2, -6.5, 4.4, 4.6, 16, 5.2, 0, Math.PI * 2, 0.1),
        color: INK_HEX.jet,
        fillColor: INK_HEX.white,
        closed: true,
        size: 1.55,
        thinning: 0.14,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleEllipse(5.2, -6.5, 4.4, 4.6, 16, 5.3, 0, Math.PI * 2, 0.1),
        color: INK_HEX.jet,
        fillColor: INK_HEX.white,
        closed: true,
        size: 1.55,
        thinning: 0.14,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleEllipse(-5.0, -6.5, 1.3, 1.3, 8, 5.4, 0, Math.PI * 2, 0.04),
        color: INK_HEX.jet,
        fillColor: INK_HEX.jet,
        closed: true,
        size: 1.3,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleEllipse(5.4, -6.5, 1.3, 1.3, 8, 5.5, 0, Math.PI * 2, 0.04),
        color: INK_HEX.jet,
        fillColor: INK_HEX.jet,
        closed: true,
        size: 1.3,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleCubic([0, -4], [2.4, 0.5], [1.8, 2.5], [-1.2, 2], 8, 5.6, 0.08),
        color: INK_HEX.jet,
        size: 1.4,
        thinning: 0.18,
        taperStart: 1,
        taperEnd: 1,
        detailOnly: true,
      },
      {
        points: sampleRoundedRect(-8.5, 5.5, 17, 7.2, 2.5, 5.7),
        color: INK_HEX.jet,
        fillColor: INK_HEX.white,
        closed: true,
        size: 1.5,
        thinning: 0.14,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleSegment([-8.2, 9.1], [8.2, 9.1], 6, 5.8, 0, 0.08),
        color: INK_HEX.jet,
        size: 1.15,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleSegment([-3, 5.8], [-3, 12.4], 4, 5.9, 0, 0.06),
        color: INK_HEX.jet,
        size: 1.1,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleSegment([3, 5.8], [3, 12.4], 4, 6.0, 0, 0.06),
        color: INK_HEX.jet,
        size: 1.1,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleEllipse(-6, 20, 2.2, 1.5, 8, 6.1, 0, Math.PI * 2, 0.08),
        color: '#3F6212',
        fillColor: '#65A30D',
        closed: true,
        size: 1.15,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleEllipse(6.5, 17, 2.0, 1.4, 8, 6.2, 0, Math.PI * 2, 0.08),
        color: '#3F6212',
        fillColor: '#65A30D',
        closed: true,
        size: 1.15,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      }
    );

    specs.push({
      id: 'intro-pickle-rick',
      animKind: 'pickle',
      startDelay: 1360,
      duration: 580,
      pieces: raw.map((p) => transformPiece(p, cx, cy, s, -0.18)),
    });
  }

  // 8. TOM CAT (Mid-Right — chases Jerry in Alive mode!)
  {
    const cx = clamp(width * 0.825, width - 290, width - 205);
    const cy = clamp(height * 0.495, 290, height - 270);
    const raw: AuthoredStrokePiece[] = [];

    // Tall pointed cat ears + fluffy slate-gray head
    const tomHead: Array<[number, number]> = [
      [-14, -14],
      [-21, -36],
      [-5, -21],
      [5, -21],
      [21, -36],
      [14, -14],
      [24, 0],
      [28, 9],
      [18, 17],
      [0, 22],
      [-18, 17],
      [-28, 9],
      [-24, 0],
    ];
    raw.push(
      {
        points: samplePolygon(tomHead, true, 4, 14.0, 0.2),
        color: INK_HEX.jet,
        fillColor: '#94A3B8',
        closed: true,
        size: 2.05,
        thinning: 0.22,
        taperStart: 0,
        taperEnd: 0,
      },
      // Pink inner ear triangles
      {
        points: samplePolygon(
          [
            [-13, -17],
            [-17.5, -30],
            [-8, -20],
          ],
          true,
          3,
          14.1,
          0.12
        ),
        color: INK_HEX.jet,
        fillColor: '#F9A8D4',
        closed: true,
        size: 1.35,
        thinning: 0.14,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: samplePolygon(
          [
            [13, -17],
            [17.5, -30],
            [8, -20],
          ],
          true,
          3,
          14.2,
          0.12
        ),
        color: INK_HEX.jet,
        fillColor: '#F9A8D4',
        closed: true,
        size: 1.35,
        thinning: 0.14,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      // Classic white lower muzzle & cheek puffs
      {
        points: sampleEllipse(0, 10.5, 19, 10.5, 24, 14.3, 0, Math.PI * 2, 0.16),
        color: INK_HEX.jet,
        fillColor: INK_HEX.white,
        closed: true,
        size: 1.6,
        thinning: 0.16,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      // Sly yellow-green cat eyes
      {
        points: sampleEllipse(-7.2, -5.5, 5.2, 6.8, 16, 14.4, 0, Math.PI * 2, 0.1),
        color: INK_HEX.jet,
        fillColor: '#FEF08A',
        closed: true,
        size: 1.55,
        thinning: 0.14,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleEllipse(7.2, -5.5, 5.2, 6.8, 16, 14.5, 0, Math.PI * 2, 0.1),
        color: INK_HEX.jet,
        fillColor: '#FEF08A',
        closed: true,
        size: 1.55,
        thinning: 0.14,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      // Mischievous heavy eyelids + pupils looking right toward Jerry
      {
        points: sampleSegment([-13, -9.5], [-2, -7.5], 5, 14.6, -0.5, 0.08),
        color: INK_HEX.jet,
        size: 1.8,
        thinning: 0.16,
        taperStart: 1,
        taperEnd: 1,
        detailOnly: true,
      },
      {
        points: sampleSegment([2, -7.5], [13, -9.5], 5, 14.7, -0.5, 0.08),
        color: INK_HEX.jet,
        size: 1.8,
        thinning: 0.16,
        taperStart: 1,
        taperEnd: 1,
        detailOnly: true,
      },
      {
        points: sampleEllipse(-5.2, -4.5, 1.9, 2.6, 10, 14.8, 0, Math.PI * 2, 0.05),
        color: INK_HEX.jet,
        fillColor: INK_HEX.jet,
        closed: true,
        size: 1.3,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleEllipse(9.2, -4.5, 1.9, 2.6, 10, 14.9, 0, Math.PI * 2, 0.05),
        color: INK_HEX.jet,
        fillColor: INK_HEX.jet,
        closed: true,
        size: 1.3,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      // Cute triangle cat nose + cheeky smile
      {
        points: samplePolygon(
          [
            [-4.2, 4.5],
            [4.2, 4.5],
            [0, 8.8],
          ],
          true,
          3,
          15.0,
          0.08
        ),
        color: INK_HEX.jet,
        fillColor: INK_HEX.jet,
        closed: true,
        size: 1.4,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleCubic([-9, 13.5], [-3, 17], [3, 17], [9, 13.5], 10, 15.1, 0.1),
        color: INK_HEX.jet,
        size: 1.55,
        thinning: 0.18,
        taperStart: 1,
        taperEnd: 1,
        detailOnly: true,
      },
      // Sleek cat whiskers
      {
        points: sampleSegment([-16, 9], [-32, 6], 5, 15.2, -0.8, 0.08),
        color: INK_HEX.jet,
        size: 1.25,
        thinning: 0.25,
        taperStart: 0,
        taperEnd: 3,
        detailOnly: true,
      },
      {
        points: sampleSegment([-16, 13], [-31, 14], 5, 15.3, 0.6, 0.08),
        color: INK_HEX.jet,
        size: 1.25,
        thinning: 0.25,
        taperStart: 0,
        taperEnd: 3,
        detailOnly: true,
      },
      {
        points: sampleSegment([16, 9], [32, 6], 5, 15.4, -0.8, 0.08),
        color: INK_HEX.jet,
        size: 1.25,
        thinning: 0.25,
        taperStart: 0,
        taperEnd: 3,
        detailOnly: true,
      },
      {
        points: sampleSegment([16, 13], [31, 14], 5, 15.5, 0.6, 0.08),
        color: INK_HEX.jet,
        size: 1.25,
        thinning: 0.25,
        taperStart: 0,
        taperEnd: 3,
        detailOnly: true,
      }
    );

    specs.push({
      id: 'intro-tom',
      animKind: 'tom',
      startDelay: 1540,
      duration: 680,
      pieces: raw.map((p) => transformPiece(p, cx, cy, s, -0.04)),
    });
  }

  // 9. JERRY MOUSE + SWISS CHEESE (Mid-Right beside Tom — independent body!)
  {
    const cx = clamp(width * 0.922, width - 135, width - 82);
    const cy = clamp(height * 0.525, 315, height - 245);
    const raw: AuthoredStrokePiece[] = [];

    raw.push(
      // Huge round Jerry mouse ears
      {
        points: sampleEllipse(-15, -14, 11, 11.5, 20, 16.0, 0, Math.PI * 2, 0.18),
        color: INK_HEX.jet,
        fillColor: '#D97706',
        closed: true,
        size: 1.95,
        thinning: 0.2,
        taperStart: 0,
        taperEnd: 0,
      },
      {
        points: sampleEllipse(15, -14, 11, 11.5, 20, 16.1, 0, Math.PI * 2, 0.18),
        color: INK_HEX.jet,
        fillColor: '#D97706',
        closed: true,
        size: 1.95,
        thinning: 0.2,
        taperStart: 0,
        taperEnd: 0,
      },
      {
        points: sampleEllipse(-15, -14, 6.5, 7, 14, 16.2, 0, Math.PI * 2, 0.12),
        color: INK_HEX.jet,
        fillColor: '#F9A8D4',
        closed: true,
        size: 1.3,
        thinning: 0.14,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleEllipse(15, -14, 6.5, 7, 14, 16.3, 0, Math.PI * 2, 0.12),
        color: INK_HEX.jet,
        fillColor: '#F9A8D4',
        closed: true,
        size: 1.3,
        thinning: 0.14,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      // Caramel mouse head
      {
        points: sampleEllipse(0, 0, 14.5, 14, 24, 16.4, 0, Math.PI * 2, 0.18),
        color: INK_HEX.jet,
        fillColor: '#D97706',
        closed: true,
        size: 2.0,
        thinning: 0.22,
        taperStart: 0,
        taperEnd: 0,
      },
      // Warm cream lower cheeks/muzzle
      {
        points: sampleEllipse(0, 6, 12.5, 7.5, 18, 16.5, 0, Math.PI * 2, 0.14),
        color: INK_HEX.jet,
        fillColor: '#FEF3C7',
        closed: true,
        size: 1.45,
        thinning: 0.14,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      // Big adorable oval mouse eyes
      {
        points: sampleEllipse(-4.8, -3, 3.8, 5.2, 14, 16.6, 0, Math.PI * 2, 0.08),
        color: INK_HEX.jet,
        fillColor: INK_HEX.white,
        closed: true,
        size: 1.45,
        thinning: 0.14,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleEllipse(4.8, -3, 3.8, 5.2, 14, 16.7, 0, Math.PI * 2, 0.08),
        color: INK_HEX.jet,
        fillColor: INK_HEX.white,
        closed: true,
        size: 1.45,
        thinning: 0.14,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleEllipse(-5.2, -2.5, 1.5, 2.2, 8, 16.8, 0, Math.PI * 2, 0.04),
        color: INK_HEX.jet,
        fillColor: INK_HEX.jet,
        closed: true,
        size: 1.25,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleEllipse(4.4, -2.5, 1.5, 2.2, 8, 16.9, 0, Math.PI * 2, 0.04),
        color: INK_HEX.jet,
        fillColor: INK_HEX.jet,
        closed: true,
        size: 1.25,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      // Tiny button nose + happy smile
      {
        points: sampleEllipse(0, 3.2, 2.5, 1.9, 10, 17.0, 0, Math.PI * 2, 0.05),
        color: INK_HEX.jet,
        fillColor: INK_HEX.jet,
        closed: true,
        size: 1.3,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleSegment([-5, 8.5], [5, 8.5], 6, 17.1, 2.5, 0.08),
        color: INK_HEX.jet,
        size: 1.4,
        thinning: 0.16,
        taperStart: 1,
        taperEnd: 1,
        detailOnly: true,
      },
      // Classic golden Swiss cheese wedge nestled right below Jerry!
      {
        points: samplePolygon(
          [
            [-11, 24],
            [14, 17],
            [14, 29],
            [-11, 29],
          ],
          true,
          4,
          17.2,
          0.14
        ),
        color: INK_HEX.jet,
        fillColor: '#FACC15',
        closed: true,
        size: 1.6,
        thinning: 0.16,
        taperStart: 0,
        taperEnd: 0,
      },
      {
        points: sampleEllipse(4, 24.5, 2.1, 2.1, 8, 17.3, 0, Math.PI * 2, 0.05),
        color: '#B45309',
        fillColor: '#F59E0B',
        closed: true,
        size: 1.15,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleEllipse(-3, 26, 1.5, 1.5, 8, 17.4, 0, Math.PI * 2, 0.05),
        color: '#B45309',
        fillColor: '#F59E0B',
        closed: true,
        size: 1.1,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      }
    );

    specs.push({
      id: 'intro-jerry',
      animKind: 'jerry',
      startDelay: 1750,
      duration: 580,
      pieces: raw.map((p) => transformPiece(p, cx, cy, s * 0.92, 0.06)),
    });
  }

  // 10. MICKEY MOUSE (Bottom-Left)
  {
    const cx = clamp(width * 0.105, 96, 170);
    const cy = clamp(height * 0.78, height - 210, height - 135);
    const raw: AuthoredStrokePiece[] = [];

    // Iconic Mickey round jet-black ears + head + heart face mask
    raw.push(
      {
        points: sampleEllipse(-22, -23, 15, 15, 22, 18.0, 0, Math.PI * 2, 0.16),
        color: INK_HEX.jet,
        fillColor: '#18181B',
        closed: true,
        size: 2.0,
        thinning: 0.2,
        taperStart: 0,
        taperEnd: 0,
      },
      {
        points: sampleEllipse(22, -23, 15, 15, 22, 18.1, 0, Math.PI * 2, 0.16),
        color: INK_HEX.jet,
        fillColor: '#18181B',
        closed: true,
        size: 2.0,
        thinning: 0.2,
        taperStart: 0,
        taperEnd: 0,
      },
      {
        points: sampleEllipse(0, 1, 24, 23, 30, 18.2, 0, Math.PI * 2, 0.18),
        color: INK_HEX.jet,
        fillColor: '#18181B',
        closed: true,
        size: 2.05,
        thinning: 0.2,
        taperStart: 0,
        taperEnd: 0,
      },
      // Classic Mickey heart-shaped peach face mask + plump cheeks
      {
        points: [
          ...sampleCubic([0, -14], [-14, -20], [-20, -4], [-18, 5], 12, 18.3, 0.14),
          ...sampleCubic([-18, 5], [-26, 12], [-17, 24], [0, 24], 12, 18.4, 0.14).slice(1),
          ...sampleCubic([0, 24], [17, 24], [26, 12], [18, 5], 12, 18.5, 0.14).slice(1),
          ...sampleCubic([18, 5], [20, -4], [14, -20], [0, -14], 12, 18.6, 0.14).slice(1),
        ],
        color: INK_HEX.jet,
        fillColor: '#FEF3C7',
        closed: true,
        size: 1.75,
        thinning: 0.18,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      // Tall classic oval Mickey eyes + glossy black pupils
      {
        points: sampleEllipse(-6, -5.5, 4.2, 7.6, 16, 18.7, 0, Math.PI * 2, 0.08),
        color: INK_HEX.jet,
        fillColor: INK_HEX.white,
        closed: true,
        size: 1.5,
        thinning: 0.14,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleEllipse(6, -5.5, 4.2, 7.6, 16, 18.8, 0, Math.PI * 2, 0.08),
        color: INK_HEX.jet,
        fillColor: INK_HEX.white,
        closed: true,
        size: 1.5,
        thinning: 0.14,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleEllipse(-5.2, -3.2, 2.0, 3.8, 10, 18.9, 0, Math.PI * 2, 0.05),
        color: INK_HEX.jet,
        fillColor: INK_HEX.jet,
        closed: true,
        size: 1.3,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleEllipse(5.2, -3.2, 2.0, 3.8, 10, 19.0, 0, Math.PI * 2, 0.05),
        color: INK_HEX.jet,
        fillColor: INK_HEX.jet,
        closed: true,
        size: 1.3,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      // Protruding horizontal oval black Mickey nose
      {
        points: sampleEllipse(0, 5.2, 6.2, 4.0, 14, 19.1, 0, Math.PI * 2, 0.08),
        color: INK_HEX.jet,
        fillColor: INK_HEX.jet,
        closed: true,
        size: 1.45,
        thinning: 0.12,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      // Joyful big Mickey smile + red tongue peek
      {
        points: sampleCubic([-14, 9.5], [-6, 19.5], [6, 19.5], [14, 9.5], 14, 19.2, 0.12),
        color: INK_HEX.jet,
        size: 1.7,
        thinning: 0.18,
        taperStart: 1,
        taperEnd: 1,
        detailOnly: true,
      },
      {
        points: samplePolygon(
          [
            [-6, 14.8],
            [6, 14.8],
            [4.5, 20.5],
            [0, 21.8],
            [-4.5, 20.5],
          ],
          true,
          3,
          19.3,
          0.1
        ),
        color: INK_HEX.jet,
        fillColor: '#EF4444',
        closed: true,
        size: 1.35,
        thinning: 0.12,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      }
    );

    specs.push({
      id: 'intro-mickey',
      animKind: 'mickey',
      startDelay: 1940,
      duration: 680,
      pieces: raw.map((p) => transformPiece(p, cx, cy, s, -0.06)),
    });
  }

  // 11. SCOOBY-DOO (Bottom-Center-Left with Turquoise Collar & Gold SD Tag!)
  if (!compact) {
    const cx = clamp(width * 0.25, 275, 390);
    const cy = clamp(height * 0.785, height - 205, height - 135);
    const raw: AuthoredStrokePiece[] = [];

    raw.push(
      // Perked Great Dane ears
      {
        points: samplePolygon(
          [
            [-14, -14],
            [-23, -34],
            [-9, -30],
            [-6, -16],
          ],
          true,
          4,
          20.0,
          0.18
        ),
        color: INK_HEX.jet,
        fillColor: '#92400E',
        closed: true,
        size: 1.9,
        thinning: 0.2,
        taperStart: 0,
        taperEnd: 0,
      },
      {
        points: samplePolygon(
          [
            [6, -16],
            [9, -30],
            [23, -34],
            [14, -14],
          ],
          true,
          4,
          20.1,
          0.18
        ),
        color: INK_HEX.jet,
        fillColor: '#92400E',
        closed: true,
        size: 1.9,
        thinning: 0.2,
        taperStart: 0,
        taperEnd: 0,
      },
      // Chestnut-brown Scooby head + chunky Great Dane snout
      {
        points: samplePolygon(
          [
            [-15, -16],
            [15, -16],
            [18, -2],
            [23, 8],
            [16, 19],
            [-16, 19],
            [-23, 8],
            [-18, -2],
          ],
          true,
          4,
          20.2,
          0.22
        ),
        color: INK_HEX.jet,
        fillColor: '#B45309',
        closed: true,
        size: 2.05,
        thinning: 0.22,
        taperStart: 0,
        taperEnd: 0,
      },
      // Goofy wide white eyes + arched black eyebrows
      {
        points: sampleEllipse(-6.2, -7, 4.8, 5.8, 16, 20.3, 0, Math.PI * 2, 0.1),
        color: INK_HEX.jet,
        fillColor: INK_HEX.white,
        closed: true,
        size: 1.5,
        thinning: 0.14,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleEllipse(6.2, -7, 4.8, 5.8, 16, 20.4, 0, Math.PI * 2, 0.1),
        color: INK_HEX.jet,
        fillColor: INK_HEX.white,
        closed: true,
        size: 1.5,
        thinning: 0.14,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleEllipse(-5.5, -6.5, 1.7, 2.2, 8, 20.5, 0, Math.PI * 2, 0.04),
        color: INK_HEX.jet,
        fillColor: INK_HEX.jet,
        closed: true,
        size: 1.3,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleEllipse(5.5, -6.5, 1.7, 2.2, 8, 20.6, 0, Math.PI * 2, 0.04),
        color: INK_HEX.jet,
        fillColor: INK_HEX.jet,
        closed: true,
        size: 1.3,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      // Big shiny black Scooby snout nose
      {
        points: sampleEllipse(0, 3.5, 7.2, 4.8, 16, 20.7, 0, Math.PI * 2, 0.1),
        color: INK_HEX.jet,
        fillColor: INK_HEX.jet,
        closed: true,
        size: 1.55,
        thinning: 0.12,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      // Happy goofy grin + floppy pink tongue
      {
        points: sampleCubic([-12, 11], [-4, 15.5], [4, 15.5], [12, 11], 10, 20.8, 0.1),
        color: INK_HEX.jet,
        size: 1.6,
        thinning: 0.16,
        taperStart: 1,
        taperEnd: 1,
        detailOnly: true,
      },
      {
        points: samplePolygon(
          [
            [-4, 14],
            [4.5, 14],
            [6.2, 22],
            [0.5, 24],
            [-4.5, 20.5],
          ],
          true,
          3,
          20.9,
          0.1
        ),
        color: INK_HEX.jet,
        fillColor: '#F472B6',
        closed: true,
        size: 1.4,
        thinning: 0.14,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      // Iconic bright TURQUOISE collar!
      {
        points: sampleRoundedRect(-17, 19.5, 34, 7.5, 3, 21.0),
        color: INK_HEX.jet,
        fillColor: '#06B6D4',
        closed: true,
        size: 1.75,
        thinning: 0.16,
        taperStart: 0,
        taperEnd: 0,
      },
      // Iconic GOLD DIAMOND "SD" tag!
      {
        points: samplePolygon(
          [
            [0, 23],
            [7.5, 30.5],
            [0, 38],
            [-7.5, 30.5],
          ],
          true,
          3,
          21.1,
          0.1
        ),
        color: INK_HEX.jet,
        fillColor: '#FACC15',
        closed: true,
        size: 1.6,
        thinning: 0.14,
        taperStart: 0,
        taperEnd: 0,
      }
    );

    specs.push({
      id: 'intro-scooby',
      animKind: 'scooby',
      startDelay: 2150,
      duration: 680,
      pieces: raw.map((p) => transformPiece(p, cx, cy, s * 0.96, 0.05)),
    });
  }

  // 12. MR. MEESEEKS (Bottom-Right — completing the Rick & Morty squad!)
  {
    const cx = clamp(width * 0.885, width - 195, width - 110);
    const cy = clamp(height * 0.78, height - 210, height - 135);
    const raw: AuthoredStrokePiece[] = [];

    raw.push(
      // Wispy signature orange hair tuft on top!
      {
        points: sampleCubic([0, -22], [-7, -33], [-2, -37], [3, -31], 10, 22.0, 0.14),
        color: '#F97316',
        size: 2.2,
        thinning: 0.35,
        taperStart: 0,
        taperEnd: 4,
        detailOnly: true,
      },
      {
        points: sampleCubic([1, -22], [8, -32], [11, -29], [6, -24], 8, 22.1, 0.14),
        color: '#F97316',
        size: 2.0,
        thinning: 0.35,
        taperStart: 0,
        taperEnd: 4,
        detailOnly: true,
      },
      // Electric sky-blue Meeseeks round head
      {
        points: sampleEllipse(0, 0, 21, 22, 28, 22.2, 0, Math.PI * 2, 0.2),
        color: INK_HEX.jet,
        fillColor: '#38BDF8',
        closed: true,
        size: 2.05,
        thinning: 0.22,
        taperStart: 0,
        taperEnd: 0,
      },
      // Enthusiastic raised brows
      {
        points: sampleSegment([-12, -10.5], [-4.5, -13], 5, 22.3, -1.2, 0.08),
        color: INK_HEX.jet,
        size: 1.55,
        thinning: 0.18,
        taperStart: 1,
        taperEnd: 1,
        detailOnly: true,
      },
      {
        points: sampleSegment([4.5, -13], [12, -10.5], 5, 22.4, -1.2, 0.08),
        color: INK_HEX.jet,
        size: 1.55,
        thinning: 0.18,
        taperStart: 1,
        taperEnd: 1,
        detailOnly: true,
      },
      // Wide ecstatic white eyes + pupils
      {
        points: sampleEllipse(-6.8, -3, 5.5, 5.8, 16, 22.5, 0, Math.PI * 2, 0.1),
        color: INK_HEX.jet,
        fillColor: INK_HEX.white,
        closed: true,
        size: 1.55,
        thinning: 0.14,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleEllipse(6.8, -3, 5.5, 5.8, 16, 22.6, 0, Math.PI * 2, 0.1),
        color: INK_HEX.jet,
        fillColor: INK_HEX.white,
        closed: true,
        size: 1.55,
        thinning: 0.14,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleEllipse(-6.5, -3, 1.5, 1.5, 8, 22.7, 0, Math.PI * 2, 0.04),
        color: INK_HEX.jet,
        fillColor: INK_HEX.jet,
        closed: true,
        size: 1.3,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleEllipse(6.5, -3, 1.5, 1.5, 8, 22.8, 0, Math.PI * 2, 0.04),
        color: INK_HEX.jet,
        fillColor: INK_HEX.jet,
        closed: true,
        size: 1.3,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      // Giant toothy "Look at me!" grin
      {
        points: [
          ...sampleSegment([-12.5, 7], [12.5, 7], 8, 22.9, 1.2, 0.1),
          ...sampleCubic([12.5, 7], [10, 18.5], [-10, 18.5], [-12.5, 7], 14, 23.0, 0.12).slice(1),
        ],
        color: INK_HEX.jet,
        fillColor: INK_HEX.white,
        closed: true,
        size: 1.65,
        thinning: 0.16,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleSegment([-10.5, 11.5], [10.5, 11.5], 6, 23.1, 0.6, 0.08),
        color: INK_HEX.jet,
        size: 1.2,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      }
    );

    specs.push({
      id: 'intro-meeseeks',
      animKind: 'meeseeks',
      startDelay: 2360,
      duration: 620,
      pieces: raw.map((p) => transformPiece(p, cx, cy, s * 0.96, 0.06)),
    });
  }

  return specs;
}
