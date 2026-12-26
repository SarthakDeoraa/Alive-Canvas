import { GRID_THEME } from '../constants/palette';
import type {
  MotionParticle,
  RawPoint,
  RoamPellet,
  SketchEntity,
} from '../types/sketch';
import {
  buildClosedFillPath2D,
  buildStrokePath2D,
  slicePointsByArcProgress,
} from './StrokeGeometry';

export interface ActiveStrokeRender {
  points: RawPoint[];
  color: string;
  size: number;
  cachedPath: Path2D | null;
}

export interface ReticleRenderState {
  x: number;
  y: number;
  visible: boolean;
  isDrawing: boolean;
  color: string;
}

/**
 * Dual-layer DPR-aware Canvas2D renderer:
 * - gridCanvas: pure uniform vertical & horizontal boxy square grid on #FCFCFA paper
 * - inkCanvas: 60-120fps fine-liner strokes, spot fills, live Pac-Man chomping,
 *   Ghost skirt ripples, spinning Portal spiral, pellets, motion sparks, and minimal nib dot
 */
export class CanvasRenderer {
  private gridCanvas: HTMLCanvasElement;
  private inkCanvas: HTMLCanvasElement;
  private gridCtx: CanvasRenderingContext2D;
  private inkCtx: CanvasRenderingContext2D;

  private width = 1440;
  private height = 900;
  private dpr = 1;

  constructor(gridCanvas: HTMLCanvasElement, inkCanvas: HTMLCanvasElement) {
    this.gridCanvas = gridCanvas;
    this.inkCanvas = inkCanvas;

    const gCtx = gridCanvas.getContext('2d', { alpha: false });
    const iCtx = inkCanvas.getContext('2d', { alpha: true });
    if (!gCtx || !iCtx) {
      throw new Error('Failed to acquire 2D canvas rendering contexts.');
    }
    this.gridCtx = gCtx;
    this.inkCtx = iCtx;
  }

  public resize(width: number, height: number, dpr: number): void {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    this.dpr = Math.min(Math.max(dpr, 1), 3);

    const backingW = Math.round(this.width * this.dpr);
    const backingH = Math.round(this.height * this.dpr);

    for (const canvas of [this.gridCanvas, this.inkCanvas]) {
      if (canvas.width !== backingW || canvas.height !== backingH) {
        canvas.width = backingW;
        canvas.height = backingH;
      }
      canvas.style.width = `${this.width}px`;
      canvas.style.height = `${this.height}px`;
    }

    this.gridCtx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.inkCtx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    this.renderStaticGrid();
  }

  private renderStaticGrid(): void {
    const ctx = this.gridCtx;
    const w = this.width;
    const h = this.height;

    ctx.fillStyle = GRID_THEME.paperBase;
    ctx.fillRect(0, 0, w, h);

    const step = GRID_THEME.gridSizePx;
    const startX = (((w * 0.5) % step) + step) % step;
    const startY = (((h * 0.5) % step) + step) % step;

    ctx.beginPath();
    ctx.strokeStyle = GRID_THEME.gridLine;
    ctx.lineWidth = 1;

    for (let x = startX; x <= w; x += step) {
      const sx = Math.floor(x) + 0.5;
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, h);
    }

    for (let y = startY; y <= h; y += step) {
      const sy = Math.floor(y) + 0.5;
      ctx.moveTo(0, sy);
      ctx.lineTo(w, sy);
    }

    ctx.stroke();
  }

  public renderFrame(params: {
    entities: SketchEntity[];
    activeStroke: ActiveStrokeRender | null;
    reticle: ReticleRenderState;
    pellets: RoamPellet[];
    particles: MotionParticle[];
  }): void {
    const { entities, activeStroke, reticle, pellets, particles } = params;
    const ctx = this.inkCtx;

    ctx.clearRect(0, 0, this.width, this.height);

    // 1. Render Alive-mode Pac-Man pellets along the grid corridor
    if (pellets.length > 0) {
      ctx.save();
      for (const pel of pellets) {
        if (pel.eaten || pel.pop <= 0.01) continue;
        const r = 4.2 * pel.pop;
        ctx.beginPath();
        ctx.fillStyle = '#FACC15';
        ctx.strokeStyle = '#18181B';
        ctx.lineWidth = 1.6;
        ctx.arc(pel.x, pel.y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }

    // 2. Render playful motion dust / chomp spark particles
    if (particles.length > 0) {
      ctx.save();
      for (const p of particles) {
        const alpha = Math.max(0, 1 - p.life / p.maxLife);
        ctx.globalAlpha = alpha;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (0.4 + 0.6 * alpha), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 3. Render all finalized and in-progress entities
    for (const entity of entities) {
      if (entity.opacity <= 0.01) continue;

      if (entity.finalized && entity.body) {
        this.renderFinalizedEntity(ctx, entity);
      } else if (entity.progress > 0) {
        this.renderProgressiveIntroEntity(ctx, entity);
      }
    }

    // 4. Render active freehand stroke while user is drawing
    if (activeStroke && activeStroke.cachedPath) {
      ctx.save();
      ctx.fillStyle = activeStroke.color;
      ctx.fill(activeStroke.cachedPath);
      ctx.restore();
    }

    // 5. Render minimal colored pen nib dot in Canvas mode (never a big circle)
    if (reticle.visible) {
      this.renderPenDot(ctx, reticle);
    }
  }

  private renderFinalizedEntity(
    ctx: CanvasRenderingContext2D,
    entity: SketchEntity
  ): void {
    const body = entity.body;
    if (!body) return;

    const lift = entity.lift;
    const baseScale = 1 + 0.014 * lift;

    ctx.save();
    if (entity.opacity < 0.995) {
      ctx.globalAlpha = entity.opacity;
    }

    ctx.translate(body.position.x, body.position.y);
    ctx.rotate(body.angle);
    ctx.scale(baseScale * entity.squashX, baseScale * entity.squashY);

    const hasShadow = lift > 0.03;
    const speedBoost = hasShadow ? Math.min(body.speed * 0.24, 2.5) : 0;

    // Live animated procedural Pac-Man (pre-drawn cast member)
    if (entity.animKind === 'pacman') {
      this.renderAnimatedPacman(
        ctx,
        entity.proceduralRadius ?? 30,
        entity.animPhase,
        entity.moveAngle,
        '#FACC15',
        '#18181B',
        2.4,
        hasShadow,
        lift,
        speedBoost
      );
      ctx.restore();
      return;
    }

    // Live animated Pinky Arcade Ghost with rippling skirt & tracking blue eyes
    if (entity.animKind === 'ghost') {
      this.renderAnimatedGhost(
        ctx,
        entity.proceduralRadius ?? 28,
        entity.animPhase,
        entity.lookDx,
        entity.lookDy,
        hasShadow,
        lift,
        speedBoost
      );
      ctx.restore();
      return;
    }

    // Standard high-FPS cached Path2D cartoon & user strokes (+ rotating Portal spiral!)
    for (const piece of entity.pieces) {
      const isSpinningSpiral =
        entity.animKind === 'portal' && piece.partRole === 'portal-spiral';

      if (isSpinningSpiral) {
        ctx.save();
        ctx.rotate(entity.animPhase * 2.2);
      }

      if (piece.fillColor && piece.localFillPath) {
        if (hasShadow && !piece.detailOnly) {
          ctx.shadowColor = `rgba(24, 24, 27, ${(0.13 * lift).toFixed(3)})`;
          ctx.shadowBlur = 3 + lift * 5 + speedBoost;
          ctx.shadowOffsetX = 0.8 * lift;
          ctx.shadowOffsetY = 2.0 * lift + speedBoost * 0.5;
        } else {
          ctx.shadowColor = 'transparent';
          ctx.shadowBlur = 0;
        }
        ctx.fillStyle = piece.fillColor;
        ctx.fill(piece.localFillPath);
      }

      if (piece.localPath) {
        if (hasShadow && !piece.fillColor && !piece.detailOnly) {
          ctx.shadowColor = `rgba(24, 24, 27, ${(0.14 * lift).toFixed(3)})`;
          ctx.shadowBlur = 3 + lift * 5 + speedBoost;
          ctx.shadowOffsetX = 0.8 * lift;
          ctx.shadowOffsetY = 2.0 * lift + speedBoost * 0.5;
        } else {
          ctx.shadowColor = 'transparent';
          ctx.shadowBlur = 0;
        }
        ctx.fillStyle = piece.color;
        ctx.fill(piece.localPath);
      }

      if (isSpinningSpiral) {
        ctx.restore();
      }
    }

    ctx.restore();
  }

  private renderAnimatedPacman(
    ctx: CanvasRenderingContext2D,
    radius: number,
    phase: number,
    dirAngle: number,
    fillColor: string,
    strokeColor: string,
    lineWidth: number,
    hasShadow: boolean,
    lift: number,
    speedBoost: number
  ): void {
    // Crisp arcade chomping oscillation (4 deg -> 35 deg half-angle)
    const chomp = 0.5 + 0.5 * Math.sin(phase * 11.5);
    const mouthHalf = 0.06 + chomp * 0.56;

    ctx.save();
    ctx.rotate(dirAngle);

    if (hasShadow) {
      ctx.shadowColor = `rgba(24, 24, 27, ${(0.14 * lift).toFixed(3)})`;
      ctx.shadowBlur = 3 + lift * 5 + speedBoost;
      ctx.shadowOffsetX = 0.8 * lift;
      ctx.shadowOffsetY = 2.0 * lift + speedBoost * 0.5;
    }

    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, radius, mouthHalf, Math.PI * 2 - mouthHalf);
    ctx.closePath();

    ctx.fillStyle = fillColor;
    ctx.fill();

    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = lineWidth;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke();

    // Keep eye cleanly above the mouth even when Pac-Man faces left!
    const normA = ((dirAngle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    const flipped = normA > Math.PI * 0.5 && normA < Math.PI * 1.5;
    const eyeY = flipped ? radius * 0.44 : -radius * 0.44;
    ctx.beginPath();
    ctx.fillStyle = strokeColor;
    ctx.arc(radius * 0.14, eyeY, Math.max(2.2, radius * 0.105), 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  private renderAnimatedGhost(
    ctx: CanvasRenderingContext2D,
    radius: number,
    phase: number,
    lookDx: number,
    lookDy: number,
    hasShadow: boolean,
    lift: number,
    speedBoost: number
  ): void {
    const r = radius;
    const bottomY = r * 1.06;
    const domeY = -r * 0.12;
    const waveShift = Math.sin(phase * 9.5) * 1.1;

    ctx.save();

    if (hasShadow) {
      ctx.shadowColor = `rgba(24, 24, 27, ${(0.14 * lift).toFixed(3)})`;
      ctx.shadowBlur = 3 + lift * 5 + speedBoost;
      ctx.shadowOffsetX = 0.8 * lift;
      ctx.shadowOffsetY = 2.0 * lift + speedBoost * 0.5;
    }

    ctx.beginPath();
    ctx.arc(0, domeY, r, Math.PI, Math.PI * 2);
    ctx.lineTo(r, bottomY);

    // 3 lively undulating scalloped tentacles along bottom skirt
    const segs = 24;
    for (let i = 1; i <= segs; i++) {
      const t = i / segs;
      const sx = r - t * (r * 2);
      const sy = bottomY - Math.abs(Math.sin(t * Math.PI * 3 + waveShift)) * (r * 0.3);
      ctx.lineTo(sx, sy);
    }
    ctx.closePath();

    ctx.fillStyle = '#F472B6';
    ctx.fill();

    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.strokeStyle = '#18181B';
    ctx.lineWidth = 2.3;
    ctx.lineJoin = 'round';
    ctx.stroke();

    // Big white oval eyes + directional electric-blue pupils tracking Pac-Man
    const eyeOffsets = [-r * 0.35, r * 0.33];
    const eyeRx = r * 0.25;
    const eyeRy = r * 0.31;
    const eyeY = domeY + r * 0.02;

    for (const ex of eyeOffsets) {
      ctx.beginPath();
      ctx.fillStyle = '#FFFFFF';
      ctx.strokeStyle = '#18181B';
      ctx.lineWidth = 1.7;
      ctx.ellipse(ex, eyeY, eyeRx, eyeRy, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.beginPath();
      ctx.fillStyle = '#0284C7';
      ctx.arc(
        ex + lookDx * (eyeRx * 0.42),
        eyeY + lookDy * (eyeRy * 0.35),
        Math.max(2.4, r * 0.115),
        0,
        Math.PI * 2
      );
      ctx.fill();
    }

    ctx.restore();
  }

  private renderProgressiveIntroEntity(
    ctx: CanvasRenderingContext2D,
    entity: SketchEntity
  ): void {
    const pieces = entity.pieces;
    if (pieces.length === 0) return;

    const weights = pieces.map((p) => Math.max(1, p.worldPoints.length));
    const totalWeight = weights.reduce((a, b) => a + b, 0);
    let consumed = 0;
    let activeTip: { x: number; y: number; color: string } | null = null;

    ctx.save();
    if (entity.opacity < 0.995) {
      ctx.globalAlpha = entity.opacity;
    }

    for (let i = 0; i < pieces.length; i++) {
      const piece = pieces[i];
      const startFrac = consumed / totalWeight;
      const endFrac = (consumed + weights[i]) / totalWeight;
      consumed += weights[i];

      if (entity.progress <= startFrac) break;

      const localProgress = Math.min(
        1,
        (entity.progress - startFrac) / Math.max(0.001, endFrac - startFrac)
      );

      if (piece.fillColor && piece.closed && localProgress > 0.72) {
        const fillAlpha = Math.min(1, (localProgress - 0.72) / 0.28);
        const fillPath = buildClosedFillPath2D(piece.worldPoints, 0, 0);
        if (fillPath) {
          ctx.save();
          ctx.globalAlpha = entity.opacity * fillAlpha;
          ctx.fillStyle = piece.fillColor;
          ctx.fill(fillPath);
          ctx.restore();
        }
      }

      const { sliced, tip } = slicePointsByArcProgress(piece.worldPoints, localProgress);
      if (sliced.length >= 1) {
        const path = buildStrokePath2D(sliced, {
          size: piece.size,
          thinning: piece.thinning,
          taperStart: piece.taperStart,
          taperEnd: localProgress >= 0.98 ? piece.taperEnd : 2,
          simulatePressure: false,
        });
        if (path) {
          ctx.fillStyle = piece.color;
          ctx.fill(path);
        }
      }

      if (localProgress < 1 && tip) {
        activeTip = { x: tip.x, y: tip.y, color: piece.color };
      }
    }

    if (activeTip) {
      ctx.beginPath();
      ctx.fillStyle = activeTip.color;
      ctx.globalAlpha = 0.85;
      ctx.arc(activeTip.x, activeTip.y, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  private renderPenDot(ctx: CanvasRenderingContext2D, reticle: ReticleRenderState): void {
    const { x, y, isDrawing, color } = reticle;
    ctx.save();
    ctx.translate(x, y);

    const r = isDrawing ? 2.4 : 3.2;

    ctx.beginPath();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.arc(0, 0, r + 1.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.fillStyle = color;
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }
}
