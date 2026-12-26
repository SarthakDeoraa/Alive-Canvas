import type { AuthoredStrokePiece, HeroLayoutMetrics, IntroDoodleSpec, RawPoint } from '../types/sketch';
import { INK_HEX } from './palette';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function wobble(t: number, seed: number, amp = 0.35): number {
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
  wobbleAmp = 0.28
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
      pressure: 0.48 + 0.12 * Math.sin(t * Math.PI),
    });
  }
  return pts;
}

function samplePolygon(
  verts: Array<[number, number]>,
  closed = true,
  stepsPerEdge = 5,
  seed = 1,
  wobbleAmp = 0.25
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
  wobbleAmp = 0.3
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
        x: corner.cx + Math.cos(a) * cr + wobble(t + c, seed, 0.22),
        y: corner.cy + Math.sin(a) * cr + wobble(t + c, seed + 3.1, 0.22),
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
  wobbleAmp = 0.3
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
      pressure: 0.46 + 0.14 * Math.sin(t * Math.PI),
    });
  }
  return pts;
}

function transformPiece(
  piece: AuthoredStrokePiece,
  cx: number,
  cy: number,
  scale: number,
  rotRad = 0
): AuthoredStrokePiece {
  const cos = Math.cos(rotRad);
  const sin = Math.sin(rotRad);
  return {
    ...piece,
    size: piece.size * scale,
    points: piece.points.map((p) => ({
      x: cx + (p.x * cos - p.y * sin) * scale,
      y: cy + (p.x * sin + p.y * cos) * scale,
      pressure: p.pressure,
    })),
  };
}

function makeStarPoints(cx: number, cy: number, rOuter: number, rInner: number, spikes: number, seed: number): RawPoint[] {
  const verts: Array<[number, number]> = [];
  for (let i = 0; i < spikes * 2; i++) {
    const a = (i * Math.PI) / spikes - Math.PI / 2;
    const r = i % 2 === 0 ? rOuter : rInner;
    verts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return samplePolygon(verts, true, 2, seed, 0.16);
}

/**
 * Generates 7 crisp fine-liner niche pop-culture doodles framing the center wordmark:
 * 1. Rick Sanchez (Rick & Morty)
 * 2. Swirling Interdimensional Portal (Rick & Morty)
 * 3. Pac-Man + Pellets + Arcade Ghost (Pac-Man)
 * 4. Pickle Rick (Rick & Morty)
 * 5. Classic Game Boy DMG-01
 * 6. Studio Ghibli Soot Sprites + Konpeito Star Candies
 * 7. Adventure Time BMO
 */
export function generateIntroDoodles(metrics: HeroLayoutMetrics): IntroDoodleSpec[] {
  const { width, height, heroRect } = metrics;
  const compact = width < 920 || height < 660;
  const scale = clamp(Math.min(width / 1440, height / 900), 0.78, 1.12);

  const heroLeft = heroRect ? heroRect.left : width * 0.28;
  const heroRight = heroRect ? heroRect.right : width * 0.72;

  const leftCol = clamp(heroLeft * 0.5, 92, width * 0.19);
  const rightCol = clamp(heroRight + (width - heroRight) * 0.5, width * 0.81, width - 92);

  const topY = clamp(height * 0.21, 108, 210);
  const midY = clamp(height * 0.50, 270, height - 250);
  const botY = clamp(height * 0.77, height - 220, height - 135);

  const specs: IntroDoodleSpec[] = [];

  // 1. RICK SANCHEZ (Top-Left)
  {
    const cx = leftCol - 10 * scale;
    const cy = topY;
    const s = 1.04 * scale;
    const rawPieces: AuthoredStrokePiece[] = [];

    // Iconic spiky cyan starburst hair crown
    const hairVerts: Array<[number, number]> = [
      [-17, 6],
      [-34, 14],
      [-23, -2],
      [-40, -14],
      [-21, -16],
      [-29, -36],
      [-10, -25],
      [0, -44],
      [10, -25],
      [29, -36],
      [21, -16],
      [40, -14],
      [23, -2],
      [34, 14],
      [17, 6],
    ];
    rawPieces.push({
      points: samplePolygon(hairVerts, true, 4, 1.1, 0.28),
      color: INK_HEX.jet,
      fillColor: '#BAE6FD',
      closed: true,
      size: 2.3,
      thinning: 0.28,
      taperStart: 0,
      taperEnd: 0,
    });

    // Narrow elongated face
    rawPieces.push({
      points: sampleEllipse(0, 7, 16.5, 23, 30, 1.2, 0, Math.PI * 2, 0.26),
      color: INK_HEX.jet,
      fillColor: '#FEF3C7',
      closed: true,
      size: 2.2,
      thinning: 0.26,
      taperStart: 0,
      taperEnd: 0,
    });

    // Little side ears
    rawPieces.push(
      {
        points: sampleEllipse(-16.5, 7, 3.2, 4.8, 12, 1.3, Math.PI * 0.45, Math.PI * 1.55, 0.15),
        color: INK_HEX.jet,
        size: 1.9,
        thinning: 0.2,
        taperStart: 2,
        taperEnd: 2,
        detailOnly: true,
      },
      {
        points: sampleEllipse(16.5, 7, 3.2, 4.8, 12, 1.4, -Math.PI * 0.55, Math.PI * 0.55, 0.15),
        color: INK_HEX.jet,
        size: 1.9,
        thinning: 0.2,
        taperStart: 2,
        taperEnd: 2,
        detailOnly: true,
      }
    );

    // Signature blue-cyan unibrow bar
    rawPieces.push({
      points: sampleRoundedRect(-12, -8, 24, 4.2, 2, 1.5),
      color: INK_HEX.jet,
      fillColor: '#7DD3FC',
      closed: true,
      size: 1.7,
      thinning: 0.2,
      taperStart: 0,
      taperEnd: 0,
      detailOnly: true,
    });

    // Wide white eyes
    rawPieces.push(
      {
        points: sampleEllipse(-6.4, 2, 5.8, 6.2, 20, 1.6, 0, Math.PI * 2, 0.15),
        color: INK_HEX.jet,
        fillColor: INK_HEX.white,
        closed: true,
        size: 1.85,
        thinning: 0.2,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleEllipse(6.4, 2, 5.8, 6.2, 20, 1.7, 0, Math.PI * 2, 0.15),
        color: INK_HEX.jet,
        fillColor: INK_HEX.white,
        closed: true,
        size: 1.85,
        thinning: 0.2,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      }
    );

    // Squiggly Rick & Morty asterisk pupils + under-eye bags
    rawPieces.push(
      {
        points: sampleSegment([-7.5, 2], [-5.2, 2], 4, 1.8, 0, 0.1),
        color: INK_HEX.jet,
        size: 2.3,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleSegment([-6.4, 0.9], [-6.4, 3.2], 4, 1.9, 0, 0.1),
        color: INK_HEX.jet,
        size: 2.3,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleSegment([5.3, 2], [7.6, 2], 4, 2.0, 0, 0.1),
        color: INK_HEX.jet,
        size: 2.3,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleSegment([6.4, 0.9], [6.4, 3.2], 4, 2.1, 0, 0.1),
        color: INK_HEX.jet,
        size: 2.3,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      // Tired under-eye lines
      {
        points: sampleSegment([-10, 10], [-3.5, 9.8], 5, 2.2, 1.2, 0.12),
        color: INK_HEX.jet,
        size: 1.4,
        thinning: 0.25,
        taperStart: 2,
        taperEnd: 2,
        detailOnly: true,
      },
      {
        points: sampleSegment([3.5, 9.8], [10, 10], 5, 2.3, 1.2, 0.12),
        color: INK_HEX.jet,
        size: 1.4,
        thinning: 0.25,
        taperStart: 2,
        taperEnd: 2,
        detailOnly: true,
      },
      // Long narrow Rick nose
      {
        points: sampleCubic([0, 6], [2.8, 12], [2.4, 15], [-1.8, 14.5], 10, 2.4, 0.12),
        color: INK_HEX.jet,
        size: 1.7,
        thinning: 0.22,
        taperStart: 2,
        taperEnd: 2,
        detailOnly: true,
      },
      // Skeptical mouth + lime lab drool
      {
        points: sampleSegment([-7.5, 20], [8, 19], 8, 2.5, -1.2, 0.14),
        color: INK_HEX.jet,
        size: 1.85,
        thinning: 0.22,
        taperStart: 2,
        taperEnd: 2,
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
          0.14
        ),
        color: INK_HEX.portal,
        fillColor: '#A3E635',
        closed: true,
        size: 1.4,
        thinning: 0.15,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      }
    );

    specs.push({
      id: 'intro-rick',
      startDelay: 120,
      duration: 520,
      pieces: rawPieces.map((p) => transformPiece(p, cx, cy, s, -0.06)),
    });
  }

  // 2. SWIRLING INTERDIMENSIONAL PORTAL (Upper-Left Accent near Rick)
  {
    const cx = leftCol + 110 * scale;
    const cy = topY - 26 * scale;
    const s = 0.94 * scale;
    const rawPieces: AuthoredStrokePiece[] = [];

    // Wobbly green portal outer blob
    const outerPts: RawPoint[] = [];
    for (let i = 0; i <= 40; i++) {
      const t = i / 40;
      const a = t * Math.PI * 2;
      const bump = 1 + 0.08 * Math.sin(a * 7 + 0.6) + 0.05 * Math.cos(a * 5);
      outerPts.push({
        x: Math.cos(a) * 24 * bump,
        y: Math.sin(a) * 32 * bump,
        pressure: 0.5,
      });
    }
    rawPieces.push({
      points: outerPts,
      color: INK_HEX.portal,
      fillColor: '#4ADE80',
      closed: true,
      size: 2.3,
      thinning: 0.28,
      taperStart: 0,
      taperEnd: 0,
    });

    // Acid-lime inner core
    const innerPts: RawPoint[] = [];
    for (let i = 0; i <= 32; i++) {
      const t = i / 32;
      const a = t * Math.PI * 2;
      const bump = 1 + 0.1 * Math.cos(a * 5 - 0.5);
      innerPts.push({
        x: Math.cos(a) * 14 * bump,
        y: Math.sin(a) * 20 * bump,
        pressure: 0.5,
      });
    }
    rawPieces.push({
      points: innerPts,
      color: '#15803D',
      fillColor: '#D9F99D',
      closed: true,
      size: 1.8,
      thinning: 0.25,
      taperStart: 0,
      taperEnd: 0,
      detailOnly: true,
    });

    // Swirling vortex spiral inside portal
    const spiralPts: RawPoint[] = [];
    for (let i = 0; i <= 42; i++) {
      const t = i / 42;
      const a = t * Math.PI * 4.4;
      const r = 1.5 + t * 17;
      spiralPts.push({
        x: Math.cos(a) * r * 0.82,
        y: Math.sin(a) * r * 1.12,
        pressure: 0.45 + 0.15 * Math.sin(t * Math.PI),
      });
    }
    rawPieces.push({
      points: spiralPts,
      color: '#166534',
      size: 1.7,
      thinning: 0.32,
      taperStart: 3,
      taperEnd: 5,
      detailOnly: true,
    });

    // Floating portal droplets
    const drops: Array<[number, number, number]> = [
      [-28, -24, 2.5],
      [27, -18, 2.1],
      [26, 22, 2.4],
    ];
    for (let i = 0; i < drops.length; i++) {
      const [dx, dy, dr] = drops[i];
      rawPieces.push({
        points: sampleEllipse(dx, dy, dr, dr, 10, 3 + i, 0, Math.PI * 2, 0.1),
        color: INK_HEX.portal,
        fillColor: '#84CC16',
        closed: true,
        size: 1.5,
        thinning: 0.15,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      });
    }

    specs.push({
      id: 'intro-portal',
      startDelay: 360,
      duration: 380,
      pieces: rawPieces.map((p) => transformPiece(p, cx, cy, s, 0.14)),
    });
  }

  // 3. PAC-MAN + PELLETS + ARCADE GHOST (Top-Right)
  {
    const cx = rightCol - 18 * scale;
    const cy = topY + 6 * scale;
    const s = 1.0 * scale;
    const rawPieces: AuthoredStrokePiece[] = [];

    // Pac-Man open-mouth wedge facing right
    const pacX = -38;
    const pacR = 20;
    const pacArc = sampleEllipse(pacX, 0, pacR, pacR, 28, 3.1, 0.56, Math.PI * 2 - 0.56, 0.22);
    const pacMouthIn = sampleSegment(
      [pacArc[pacArc.length - 1].x, pacArc[pacArc.length - 1].y],
      [pacX + 1, 0],
      6,
      3.2,
      0,
      0.15
    );
    const pacMouthOut = sampleSegment([pacX + 1, 0], [pacArc[0].x, pacArc[0].y], 6, 3.3, 0, 0.15);
    rawPieces.push({
      points: [...pacArc, ...pacMouthIn.slice(1), ...pacMouthOut.slice(1)],
      color: INK_HEX.jet,
      fillColor: '#FACC15',
      closed: true,
      size: 2.3,
      thinning: 0.24,
      taperStart: 0,
      taperEnd: 0,
    });

    // Pac-Man eye
    rawPieces.push({
      points: sampleEllipse(pacX + 2, -9.5, 2.2, 2.2, 10, 3.4, 0, Math.PI * 2, 0.08),
      color: INK_HEX.jet,
      fillColor: INK_HEX.jet,
      closed: true,
      size: 1.6,
      thinning: 0.1,
      taperStart: 0,
      taperEnd: 0,
      detailOnly: true,
    });

    // 3 Pellets lined up cleanly
    for (let i = 0; i < 3; i++) {
      const px = -11 + i * 13.5;
      rawPieces.push({
        points: sampleEllipse(px, 0, 2.7, 2.7, 10, 3.5 + i * 0.2, 0, Math.PI * 2, 0.08),
        color: INK_HEX.jet,
        fillColor: '#F59E0B',
        closed: true,
        size: 1.6,
        thinning: 0.12,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      });
    }

    // Scalloped Hot-Pink Arcade Ghost (Pinky)
    const gx = 46;
    const gr = 17;
    const ghostTop = sampleEllipse(gx, -3, gr, gr, 20, 3.9, Math.PI, Math.PI * 2, 0.2);
    const ghostRight = sampleSegment([gx + gr, -3], [gx + gr, 18], 6, 4.0, 0, 0.15);
    // 3 scalloped waves along bottom
    const ghostSkirt: RawPoint[] = [];
    const skirtSteps = 24;
    for (let i = 0; i <= skirtSteps; i++) {
      const t = i / skirtSteps;
      const sx = gx + gr - t * (gr * 2);
      const sy = 18 - Math.abs(Math.sin(t * Math.PI * 3)) * 5.2;
      ghostSkirt.push({ x: sx, y: sy, pressure: 0.5 });
    }
    const ghostLeft = sampleSegment([gx - gr, 18], [gx - gr, -3], 6, 4.1, 0, 0.15);
    rawPieces.push({
      points: [...ghostTop, ...ghostRight.slice(1), ...ghostSkirt.slice(1), ...ghostLeft.slice(1)],
      color: INK_HEX.jet,
      fillColor: '#F472B6',
      closed: true,
      size: 2.25,
      thinning: 0.24,
      taperStart: 0,
      taperEnd: 0,
    });

    // Ghost white eyes + sideways blue pupils looking left at Pac-Man
    rawPieces.push(
      {
        points: sampleEllipse(gx - 6, -3, 4.5, 5.6, 16, 4.2, 0, Math.PI * 2, 0.12),
        color: INK_HEX.jet,
        fillColor: INK_HEX.white,
        closed: true,
        size: 1.6,
        thinning: 0.15,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleEllipse(gx + 5.5, -3, 4.5, 5.6, 16, 4.3, 0, Math.PI * 2, 0.12),
        color: INK_HEX.jet,
        fillColor: INK_HEX.white,
        closed: true,
        size: 1.6,
        thinning: 0.15,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleEllipse(gx - 7.8, -2.5, 2.0, 2.2, 10, 4.4, 0, Math.PI * 2, 0.06),
        color: INK_HEX.cyan,
        fillColor: INK_HEX.cyan,
        closed: true,
        size: 1.5,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleEllipse(gx + 3.7, -2.5, 2.0, 2.2, 10, 4.5, 0, Math.PI * 2, 0.06),
        color: INK_HEX.cyan,
        fillColor: INK_HEX.cyan,
        closed: true,
        size: 1.5,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      }
    );

    specs.push({
      id: 'intro-pacman',
      startDelay: 560,
      duration: 460,
      pieces: rawPieces.map((p) => transformPiece(p, cx, cy, s, -0.05)),
    });
  }

  // 4. PICKLE RICK (Mid-Left)
  if (!compact) {
    const cx = leftCol + 4 * scale;
    const cy = midY + 4 * scale;
    const s = 1.02 * scale;
    const rawPieces: AuthoredStrokePiece[] = [];

    // Bumpy organic curved pickle silhouette
    const picklePts: RawPoint[] = [];
    const pSteps = 44;
    for (let i = 0; i <= pSteps; i++) {
      const t = i / pSteps;
      const a = t * Math.PI * 2;
      const bump = 1 + 0.065 * Math.sin(a * 9 + 0.4) + 0.04 * Math.cos(a * 5);
      const x = Math.cos(a) * 14.5 * bump + Math.sin(a) * Math.sin(a) * 2.5;
      const y = Math.sin(a) * 34 * bump;
      picklePts.push({ x, y, pressure: 0.5 });
    }
    rawPieces.push({
      points: picklePts,
      color: INK_HEX.jet,
      fillColor: '#84CC16',
      closed: true,
      size: 2.3,
      thinning: 0.25,
      taperStart: 0,
      taperEnd: 0,
    });

    // Angry V-furrowed cyan unibrow
    rawPieces.push({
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
      size: 1.6,
      thinning: 0.15,
      taperStart: 0,
      taperEnd: 0,
      detailOnly: true,
    });

    // Intense white eyes + tiny pupils
    rawPieces.push(
      {
        points: sampleEllipse(-5.2, -6.5, 4.4, 4.6, 16, 5.2, 0, Math.PI * 2, 0.12),
        color: INK_HEX.jet,
        fillColor: INK_HEX.white,
        closed: true,
        size: 1.7,
        thinning: 0.15,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleEllipse(5.2, -6.5, 4.4, 4.6, 16, 5.3, 0, Math.PI * 2, 0.12),
        color: INK_HEX.jet,
        fillColor: INK_HEX.white,
        closed: true,
        size: 1.7,
        thinning: 0.15,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleEllipse(-5.0, -6.5, 1.3, 1.3, 8, 5.4, 0, Math.PI * 2, 0.05),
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
        points: sampleEllipse(5.4, -6.5, 1.3, 1.3, 8, 5.5, 0, Math.PI * 2, 0.05),
        color: INK_HEX.jet,
        fillColor: INK_HEX.jet,
        closed: true,
        size: 1.4,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      // Tiny nose hook
      {
        points: sampleCubic([0, -4], [2.4, 0.5], [1.8, 2.5], [-1.2, 2], 8, 5.6, 0.1),
        color: INK_HEX.jet,
        size: 1.5,
        thinning: 0.2,
        taperStart: 1,
        taperEnd: 1,
        detailOnly: true,
      },
      // Angry wide grimacing teeth mouth
      {
        points: sampleRoundedRect(-8.5, 5.5, 17, 7.2, 2.5, 5.7),
        color: INK_HEX.jet,
        fillColor: INK_HEX.white,
        closed: true,
        size: 1.65,
        thinning: 0.15,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleSegment([-8.2, 9.1], [8.2, 9.1], 6, 5.8, 0, 0.1),
        color: INK_HEX.jet,
        size: 1.25,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleSegment([-3, 5.8], [-3, 12.4], 4, 5.9, 0, 0.08),
        color: INK_HEX.jet,
        size: 1.2,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleSegment([3, 5.8], [3, 12.4], 4, 6.0, 0, 0.08),
        color: INK_HEX.jet,
        size: 1.2,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      // Pickle bumps/warts
      {
        points: sampleEllipse(-6, 20, 2.2, 1.5, 8, 6.1, 0, Math.PI * 2, 0.1),
        color: '#3F6212',
        fillColor: '#65A30D',
        closed: true,
        size: 1.25,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleEllipse(6.5, 17, 2.0, 1.4, 8, 6.2, 0, Math.PI * 2, 0.1),
        color: '#3F6212',
        fillColor: '#65A30D',
        closed: true,
        size: 1.25,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleEllipse(1, 26, 2.3, 1.5, 8, 6.3, 0, Math.PI * 2, 0.1),
        color: '#3F6212',
        fillColor: '#65A30D',
        closed: true,
        size: 1.25,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      }
    );

    specs.push({
      id: 'intro-pickle-rick',
      startDelay: 820,
      duration: 420,
      pieces: rawPieces.map((p) => transformPiece(p, cx, cy, s, -0.2)),
    });
  }

  // 5. CLASSIC GAME BOY DMG-01 (Mid-Right)
  if (!compact) {
    const cx = rightCol + 2 * scale;
    const cy = midY + 4 * scale;
    const s = 1.0 * scale;
    const rawPieces: AuthoredStrokePiece[] = [];

    // Iconic Game Boy body with chamfered bottom-right corner
    const bodyVerts: Array<[number, number]> = [
      [-23, -36],
      [23, -36],
      [23, 25],
      [13, 36],
      [-23, 36],
    ];
    rawPieces.push({
      points: samplePolygon(bodyVerts, true, 6, 7.1, 0.2),
      color: INK_HEX.jet,
      fillColor: '#F4F4F5',
      closed: true,
      size: 2.3,
      thinning: 0.22,
      taperStart: 0,
      taperEnd: 0,
    });

    // Screen bezel & olive LCD screen
    rawPieces.push(
      {
        points: sampleRoundedRect(-18.5, -29, 37, 27, 3, 7.2),
        color: INK_HEX.jet,
        fillColor: '#52525B',
        closed: true,
        size: 1.65,
        thinning: 0.15,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleRoundedRect(-12.5, -24.5, 25, 18.5, 1.5, 7.3),
        color: INK_HEX.jet,
        fillColor: '#BEF264',
        closed: true,
        size: 1.6,
        thinning: 0.15,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      // Tiny battery LED dot
      {
        points: sampleEllipse(-15.5, -17, 1.4, 1.4, 8, 7.4, 0, Math.PI * 2, 0.05),
        color: INK_HEX.pink,
        fillColor: INK_HEX.pink,
        closed: true,
        size: 1.3,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      // Cute retro happy face inside LCD screen
      {
        points: sampleSegment([-6.5, -16.5], [-4.5, -18.5], 4, 7.5, 0, 0.06),
        color: '#365314',
        size: 1.45,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleSegment([-4.5, -18.5], [-2.5, -16.5], 4, 7.6, 0, 0.06),
        color: '#365314',
        size: 1.45,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleSegment([2.5, -16.5], [4.5, -18.5], 4, 7.7, 0, 0.06),
        color: '#365314',
        size: 1.45,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleSegment([4.5, -18.5], [6.5, -16.5], 4, 7.8, 0, 0.06),
        color: '#365314',
        size: 1.45,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleSegment([-3.5, -12.5], [3.5, -12.5], 6, 7.9, 2.2, 0.08),
        color: '#365314',
        size: 1.45,
        thinning: 0.15,
        taperStart: 1,
        taperEnd: 1,
        detailOnly: true,
      },
      // Classic D-Pad cross
      {
        points: sampleSegment([-16, 12], [-5, 12], 5, 8.0, 0, 0.1),
        color: INK_HEX.jet,
        size: 3.4,
        thinning: 0.05,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleSegment([-10.5, 6.5], [-10.5, 17.5], 5, 8.1, 0, 0.1),
        color: INK_HEX.jet,
        size: 3.4,
        thinning: 0.05,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      // Magenta A & B buttons
      {
        points: sampleEllipse(6, 14.5, 3.6, 3.6, 14, 8.2, 0, Math.PI * 2, 0.08),
        color: INK_HEX.jet,
        fillColor: INK_HEX.pink,
        closed: true,
        size: 1.55,
        thinning: 0.12,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleEllipse(14.5, 9.5, 3.6, 3.6, 14, 8.3, 0, Math.PI * 2, 0.08),
        color: INK_HEX.jet,
        fillColor: INK_HEX.pink,
        closed: true,
        size: 1.55,
        thinning: 0.12,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      // Start / Select diagonal pills
      {
        points: sampleSegment([-6, 26.5], [-1.5, 24.5], 4, 8.4, 0, 0.06),
        color: '#52525B',
        size: 2.0,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleSegment([1.5, 26.5], [6, 24.5], 4, 8.5, 0, 0.06),
        color: '#52525B',
        size: 2.0,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      }
    );

    specs.push({
      id: 'intro-gameboy',
      startDelay: 1060,
      duration: 450,
      pieces: rawPieces.map((p) => transformPiece(p, cx, cy, s, 0.13)),
    });
  }

  // 6. STUDIO GHIBLI SOOT SPRITES + KONPEITO STAR CANDIES (Bottom-Left)
  {
    const cx = leftCol + 18 * scale;
    const cy = botY;
    const s = 1.0 * scale;
    const rawPieces: AuthoredStrokePiece[] = [];

    // Main spiky Soot Sprite
    rawPieces.push({
      points: makeStarPoints(-18, 2, 20, 14.5, 16, 9.1),
      color: INK_HEX.jet,
      fillColor: '#27272A',
      closed: true,
      size: 2.0,
      thinning: 0.2,
      taperStart: 0,
      taperEnd: 0,
    });
    // Main sprite wide white eyes + pupils looking right at star candies
    rawPieces.push(
      {
        points: sampleEllipse(-23, 0, 4.6, 5.0, 16, 9.2, 0, Math.PI * 2, 0.1),
        color: INK_HEX.jet,
        fillColor: INK_HEX.white,
        closed: true,
        size: 1.5,
        thinning: 0.12,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleEllipse(-12.5, 0, 4.6, 5.0, 16, 9.3, 0, Math.PI * 2, 0.1),
        color: INK_HEX.jet,
        fillColor: INK_HEX.white,
        closed: true,
        size: 1.5,
        thinning: 0.12,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleEllipse(-21.5, 0.5, 1.5, 1.5, 8, 9.4, 0, Math.PI * 2, 0.05),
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
        points: sampleEllipse(-11, 0.5, 1.5, 1.5, 8, 9.5, 0, Math.PI * 2, 0.05),
        color: INK_HEX.jet,
        fillColor: INK_HEX.jet,
        closed: true,
        size: 1.3,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      // Tiny stick legs
      {
        points: sampleSegment([-23, 18], [-25, 25], 4, 9.6, 0, 0.1),
        color: INK_HEX.jet,
        size: 1.7,
        thinning: 0.15,
        taperStart: 0,
        taperEnd: 1,
        detailOnly: true,
      },
      {
        points: sampleSegment([-13, 18], [-11, 25], 4, 9.7, 0, 0.1),
        color: INK_HEX.jet,
        size: 1.7,
        thinning: 0.15,
        taperStart: 0,
        taperEnd: 1,
        detailOnly: true,
      }
    );

    // Smaller companion Soot Sprite
    rawPieces.push({
      points: makeStarPoints(17, 10, 14, 10.2, 13, 9.8),
      color: INK_HEX.jet,
      fillColor: '#27272A',
      closed: true,
      size: 1.85,
      thinning: 0.2,
      taperStart: 0,
      taperEnd: 0,
    });
    rawPieces.push(
      {
        points: sampleEllipse(13.5, 9, 3.5, 3.8, 14, 9.9, 0, Math.PI * 2, 0.08),
        color: INK_HEX.jet,
        fillColor: INK_HEX.white,
        closed: true,
        size: 1.35,
        thinning: 0.12,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleEllipse(21.2, 9, 3.5, 3.8, 14, 10.0, 0, Math.PI * 2, 0.08),
        color: INK_HEX.jet,
        fillColor: INK_HEX.white,
        closed: true,
        size: 1.35,
        thinning: 0.12,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleEllipse(14.3, 8.5, 1.2, 1.2, 8, 10.1, 0, Math.PI * 2, 0.04),
        color: INK_HEX.jet,
        fillColor: INK_HEX.jet,
        closed: true,
        size: 1.15,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleEllipse(22, 8.5, 1.2, 1.2, 8, 10.2, 0, Math.PI * 2, 0.04),
        color: INK_HEX.jet,
        fillColor: INK_HEX.jet,
        closed: true,
        size: 1.15,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      }
    );

    // 3 Colorful Konpeito Star Candies
    rawPieces.push(
      {
        points: makeStarPoints(11, -13, 7.5, 3.6, 5, 10.3),
        color: INK_HEX.jet,
        fillColor: '#FACC15',
        closed: true,
        size: 1.5,
        thinning: 0.15,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: makeStarPoints(29, -8, 6.2, 3.0, 5, 10.4),
        color: INK_HEX.jet,
        fillColor: '#F472B6',
        closed: true,
        size: 1.45,
        thinning: 0.15,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: makeStarPoints(36, 8, 5.5, 2.7, 5, 10.5),
        color: INK_HEX.jet,
        fillColor: '#38BDF8',
        closed: true,
        size: 1.4,
        thinning: 0.15,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      }
    );

    specs.push({
      id: 'intro-soot-sprites',
      startDelay: 1300,
      duration: 460,
      pieces: rawPieces.map((p) => transformPiece(p, cx, cy, s, -0.04)),
    });
  }

  // 7. ADVENTURE TIME BMO (Bottom-Right)
  {
    const cx = rightCol - 16 * scale;
    const cy = botY - 2 * scale;
    const s = 1.0 * scale;
    const rawPieces: AuthoredStrokePiece[] = [];

    // Main teal console box
    rawPieces.push({
      points: sampleRoundedRect(-22, -28, 44, 52, 4.5, 11.1),
      color: INK_HEX.jet,
      fillColor: '#5EEAD4',
      closed: true,
      size: 2.3,
      thinning: 0.22,
      taperStart: 0,
      taperEnd: 0,
    });

    // Pale mint face screen
    rawPieces.push({
      points: sampleRoundedRect(-16, -22, 32, 21, 3, 11.2),
      color: INK_HEX.jet,
      fillColor: '#CCFBF1',
      closed: true,
      size: 1.75,
      thinning: 0.15,
      taperStart: 0,
      taperEnd: 0,
      detailOnly: true,
    });

    // BMO happy eyes + smile
    rawPieces.push(
      {
        points: sampleEllipse(-7, -13.5, 1.6, 1.6, 8, 11.3, 0, Math.PI * 2, 0.05),
        color: INK_HEX.jet,
        fillColor: INK_HEX.jet,
        closed: true,
        size: 1.5,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleEllipse(7, -13.5, 1.6, 1.6, 8, 11.4, 0, Math.PI * 2, 0.05),
        color: INK_HEX.jet,
        fillColor: INK_HEX.jet,
        closed: true,
        size: 1.5,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleSegment([-5.5, -8.5], [5.5, -8.5], 8, 11.5, 3.8, 0.08),
        color: INK_HEX.jet,
        size: 1.7,
        thinning: 0.2,
        taperStart: 1,
        taperEnd: 1,
        detailOnly: true,
      },
      // Floppy slot
      {
        points: sampleSegment([-14, 3.5], [3, 3.5], 6, 11.6, 0, 0.08),
        color: '#0F766E',
        size: 2.2,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      // Yellow D-pad
      {
        points: sampleSegment([-14, 13], [-6, 13], 4, 11.7, 0, 0.06),
        color: INK_HEX.gold,
        size: 2.8,
        thinning: 0.05,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleSegment([-10, 9], [-10, 17], 4, 11.8, 0, 0.06),
        color: INK_HEX.gold,
        size: 2.8,
        thinning: 0.05,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      // Signature red/pink circle button & green pill button
      {
        points: sampleEllipse(11, 14.5, 3.6, 3.6, 12, 11.9, 0, Math.PI * 2, 0.08),
        color: INK_HEX.jet,
        fillColor: INK_HEX.pink,
        closed: true,
        size: 1.45,
        thinning: 0.12,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleEllipse(12, 5.5, 2.3, 2.3, 10, 12.0, 0, Math.PI * 2, 0.06),
        color: INK_HEX.jet,
        fillColor: '#38BDF8',
        closed: true,
        size: 1.35,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleEllipse(4.5, 16.5, 2.4, 2.4, 10, 12.1, 0, Math.PI * 2, 0.06),
        color: INK_HEX.jet,
        fillColor: '#4ADE80',
        closed: true,
        size: 1.35,
        thinning: 0.1,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      // Cute waving stick arms & legs
      {
        points: sampleCubic([-22, 4], [-31, 1], [-33, -7], [-29, -12], 8, 12.2, 0.12),
        color: INK_HEX.jet,
        size: 2.1,
        thinning: 0.18,
        taperStart: 0,
        taperEnd: 2,
        detailOnly: true,
      },
      {
        points: sampleCubic([22, 4], [31, 1], [34, -6], [30, -11], 8, 12.3, 0.12),
        color: INK_HEX.jet,
        size: 2.1,
        thinning: 0.18,
        taperStart: 0,
        taperEnd: 2,
        detailOnly: true,
      },
      {
        points: sampleSegment([-9, 24], [-9, 34], 5, 12.4, 0, 0.1),
        color: INK_HEX.jet,
        size: 2.1,
        thinning: 0.15,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      },
      {
        points: sampleSegment([9, 24], [9, 34], 5, 12.5, 0, 0.1),
        color: INK_HEX.jet,
        size: 2.1,
        thinning: 0.15,
        taperStart: 0,
        taperEnd: 0,
        detailOnly: true,
      }
    );

    specs.push({
      id: 'intro-bmo',
      startDelay: 1540,
      duration: 440,
      pieces: rawPieces.map((p) => transformPiece(p, cx, cy, s, 0.07)),
    });
  }

  return specs;
}
