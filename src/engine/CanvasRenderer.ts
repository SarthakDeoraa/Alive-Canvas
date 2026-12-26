import { GRID_THEME } from '../constants/palette';
import type { RawPoint, SketchEntity } from '../types/sketch';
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
 * - gridCanvas: clean, minimal uniform vertical & horizontal graph-paper grid (redrawn only on resize)
 * - inkCanvas: 60-120fps dynamic fine-liner ink strokes, optional spot fills, subtle lift shadows & minimal nib dot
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

  /**
   * Pure, quiet uniform vertical & horizontal boxy square grid on crisp paper.
   */
  private renderStaticGrid(): void {
    const ctx = this.gridCtx;
    const w = this.width;
    const h = this.height;

    ctx.fillStyle = GRID_THEME.paperBase;
    ctx.fillRect(0, 0, w, h);

    const step = GRID_THEME.gridSizePx;
    const startX = ((w * 0.5) % step + step) % step;
    const startY = ((h * 0.5) % step + step) % step;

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
  }): void {
    const { entities, activeStroke, reticle } = params;
    const ctx = this.inkCtx;

    ctx.clearRect(0, 0, this.width, this.height);

    // 1. Render all finalized and in-progress intro / user stroke entities
    for (const entity of entities) {
      if (entity.opacity <= 0.01) continue;

      if (entity.finalized && entity.body) {
        this.renderFinalizedEntity(ctx, entity);
      } else if (entity.progress > 0) {
        this.renderProgressiveIntroEntity(ctx, entity);
      }
    }

    // 2. Render active freehand stroke while user is drawing
    if (activeStroke && activeStroke.cachedPath) {
      ctx.save();
      ctx.fillStyle = activeStroke.color;
      ctx.fill(activeStroke.cachedPath);
      ctx.restore();
    }

    // 3. Render tiny unobtrusive ink nib dot on open canvas (no big circle!)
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
    const scale = 1 + 0.014 * lift;

    ctx.save();
    if (entity.opacity < 0.995) {
      ctx.globalAlpha = entity.opacity;
    }

    ctx.translate(body.position.x, body.position.y);
    ctx.rotate(body.angle);
    if (lift > 0.005) {
      ctx.scale(scale, scale);
    }

    // Subtle crisp paper-cutout drop shadow only when physical modes lift the strokes
    const hasShadow = lift > 0.03;
    const speedBoost = hasShadow ? Math.min(body.speed * 0.24, 2.5) : 0;

    for (const piece of entity.pieces) {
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

      // Pop in subtle interior spot fill right as its outline finishes closing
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

    // Crisp subtle fine-liner nib dot at the advancing stroke tip
    if (activeTip) {
      ctx.beginPath();
      ctx.fillStyle = activeTip.color;
      ctx.globalAlpha = 0.85;
      ctx.arc(activeTip.x, activeTip.y, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  /**
   * Minimal, zero-clutter pen nib indicator (tiny colored dot with subtle white ring).
   */
  private renderPenDot(ctx: CanvasRenderingContext2D, reticle: ReticleRenderState): void {
    const { x, y, isDrawing, color } = reticle;
    ctx.save();
    ctx.translate(x, y);

    const r = isDrawing ? 2.4 : 3.2;

    // Subtle white halo for contrast over dark strokes
    ctx.beginPath();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.arc(0, 0, r + 1.5, 0, Math.PI * 2);
    ctx.fill();

    // Crisp colored ink dot
    ctx.beginPath();
    ctx.fillStyle = color;
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }
}
