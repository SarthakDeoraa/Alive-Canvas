import { generateIntroDoodles } from '../constants/introDoodles';
import { INK_HEX } from '../constants/palette';
import type {
  DebugSnapshot,
  FinalizedPiece,
  HeroLayoutMetrics,
  PhysicsMode,
  SketchEntity,
} from '../types/sketch';
import { CanvasRenderer, type ActiveStrokeRender } from './CanvasRenderer';
import { CURSOR_FIELD_CONFIG, PhysicsWorld } from './PhysicsWorld';
import { SoundEngine } from './SoundEngine';
import {
  buildClosedFillPath2D,
  buildStrokePath2D,
  smoothInputPoints,
} from './StrokeGeometry';

const MAX_USER_STROKES = 90;
const USER_STROKE_SIZE = 3.2;

function easeOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - c, 3);
}

export interface SketchControllerCallbacks {
  onModeChange: (mode: PhysicsMode) => void;
  onCountsChange: (counts: { userCount: number; totalCount: number }) => void;
  onMuteChange?: (muted: boolean) => void;
}

/**
 * Imperative 60-120fps orchestrator owning the animation loop, Matter.js world,
 * dual-canvas renderer, fine-liner pointer drawing pipeline, intro choreography,
 * and the non-negotiable instant viewport-exit-to-No-Gravity rule.
 */
export class SketchController {
  private inkCanvas: HTMLCanvasElement;
  private renderer: CanvasRenderer;
  private physics: PhysicsWorld;
  private sound: SoundEngine;
  private callbacks: SketchControllerCallbacks;
  private measureMetrics: () => HeroLayoutMetrics;

  private entities: SketchEntity[] = [];
  private activeStroke: ActiveStrokeRender | null = null;
  private activePointerId: number | null = null;
  private activeStrokeDirty = false;
  private activeInkHex: string = INK_HEX.jet;

  private rafId: number | null = null;
  private lastFrameMs = 0;
  private introOriginMs = 0;
  private strokeSeq = 0;
  private fpsEstimate = 60;
  private disposed = false;

  private cursor = {
    x: 0,
    y: 0,
    inside: false,
    overInteractiveUI: false,
  };

  private resizeObserver: ResizeObserver | null = null;

  constructor(params: {
    gridCanvas: HTMLCanvasElement;
    inkCanvas: HTMLCanvasElement;
    measureMetrics: () => HeroLayoutMetrics;
    callbacks: SketchControllerCallbacks;
  }) {
    this.inkCanvas = params.inkCanvas;
    this.measureMetrics = params.measureMetrics;
    this.callbacks = params.callbacks;

    this.sound = new SoundEngine();
    this.physics = new PhysicsWorld({
      onCollisionImpact: (intensity) => this.sound.playCollisionImpact(intensity),
    });
    this.renderer = new CanvasRenderer(params.gridCanvas, params.inkCanvas);

    const initialMetrics = this.measureMetrics();
    this.cursor.x = initialMetrics.width * 0.5;
    this.cursor.y = initialMetrics.height * 0.5;
    this.physics.setCursorPosition(this.cursor.x, this.cursor.y, true);

    this.handleResize();
    this.bindEvents();
    this.exposeDebugHook();
    this.startIntro();
    this.startLoop();
  }

  public setInkColor(hex: string): void {
    this.activeInkHex = hex;
  }

  public setMuted(muted: boolean): void {
    this.sound.setMuted(muted);
  }

  public isMuted(): boolean {
    return this.sound.isMuted();
  }

  public setMode(nextMode: PhysicsMode, silent = false): void {
    const prev = this.physics.getMode();
    if (prev === nextMode) return;

    this.physics.setModeImmediate(nextMode, this.entities);
    if (!silent) {
      this.sound.playModeSwitch(nextMode);
    }
    this.callbacks.onModeChange(nextMode);
  }

  public undoLastStroke(): void {
    for (let i = this.entities.length - 1; i >= 0; i--) {
      const entity = this.entities[i];
      if (!entity.fadingOut) {
        entity.fadingOut = true;
        this.sound.playPenTouch(false);
        this.emitCounts();
        return;
      }
    }
  }

  public clearAll(): void {
    this.physics.clearDynamicBodies(this.entities);
    this.entities = [];
    this.activeStroke = null;
    this.activePointerId = null;
    this.emitCounts();
  }

  public replayIntro(): void {
    this.clearAll();
    this.setMode('zero', true);
    this.sound.playModeSwitch('zero');
    this.startIntro();
  }

  private startIntro(): void {
    const metrics = this.measureMetrics();
    this.physics.syncBoundsAndObstacles(
      metrics.width,
      metrics.height,
      metrics.obstacles,
      this.entities
    );

    const specs = generateIntroDoodles(metrics);
    this.introOriginMs = performance.now();

    for (let i = 0; i < specs.length; i++) {
      const spec = specs[i];
      const pieces: FinalizedPiece[] = spec.pieces.map((p) => ({
        color: p.color,
        fillColor: p.fillColor,
        closed: p.closed ?? false,
        detailOnly: p.detailOnly ?? false,
        size: p.size,
        thinning: p.thinning ?? 0.28,
        taperStart: p.taperStart ?? 3,
        taperEnd: p.taperEnd ?? 4,
        worldPoints: p.points,
        localPath: null,
        localFillPath: null,
        centerOffsetX: 0,
        centerOffsetY: 0,
      }));

      const orbitRatio = specs.length > 1 ? i / (specs.length - 1) : 0.5;
      const orbitRadius =
        CURSOR_FIELD_CONFIG.minOrbitRadius +
        orbitRatio * (CURSOR_FIELD_CONFIG.maxOrbitRadius - CURSOR_FIELD_CONFIG.minOrbitRadius);

      this.entities.push({
        id: spec.id,
        source: 'intro',
        pieces,
        body: null,
        introStartMs: spec.startDelay,
        introDurationMs: spec.duration,
        progress: 0,
        finalized: false,
        lift: 0,
        opacity: 1,
        fadingOut: false,
        orbitRadius,
        orbitDirection: 1,
        boundingRadius: 42,
        ignoredObstacleIds: new Set(),
      });
    }

    this.emitCounts();
  }

  private finalizeEntity(entity: SketchEntity, simulatePressure: boolean): void {
    if (entity.finalized) return;
    entity.finalized = true;
    entity.progress = 1;

    // Use structural contour pieces for crisp, lightweight Matter.js collision parts
    const physicsPieces = entity.pieces.filter((p) => !p.detailOnly);
    const sourcePieces = physicsPieces.length > 0 ? physicsPieces : entity.pieces;

    const result = this.physics.createStrokeBody(
      sourcePieces.map((p) => ({ points: p.worldPoints, size: p.size })),
      entity.id
    );
    if (!result) return;

    const { body, boundingRadius } = result;
    entity.body = body;
    entity.boundingRadius = boundingRadius;

    // Cache local-space Path2D & optional fill Path2D centered on Matter.js's exact center of mass
    for (const piece of entity.pieces) {
      piece.centerOffsetX = body.position.x;
      piece.centerOffsetY = body.position.y;
      piece.localPath = buildStrokePath2D(
        piece.worldPoints,
        {
          size: piece.size,
          thinning: piece.thinning,
          taperStart: piece.taperStart,
          taperEnd: piece.taperEnd,
          simulatePressure,
        },
        body.position.x,
        body.position.y
      );
      if (piece.fillColor && piece.closed) {
        piece.localFillPath = buildClosedFillPath2D(
          piece.worldPoints,
          body.position.x,
          body.position.y
        );
      }
    }

    this.physics.addEntityBody(entity);
  }

  private emitCounts(): void {
    let userCount = 0;
    let totalCount = 0;
    for (const e of this.entities) {
      if (e.fadingOut) continue;
      totalCount++;
      if (e.source === 'user') userCount++;
    }
    this.callbacks.onCountsChange({ userCount, totalCount });
  }

  /**
   * Non-negotiable Instant Exit-to-No-Gravity handler.
   * Executes synchronously inside the exit event callback with zero frame lag.
   */
  private handleViewportExit = (): void => {
    this.cursor.inside = false;
    this.cursor.overInteractiveUI = false;

    if (this.physics.getMode() !== 'zero') {
      this.physics.setModeImmediate('zero', this.entities);
      this.sound.playExitRelease();
      this.callbacks.onModeChange('zero');
    }
  };

  private onDocMouseLeave = (): void => {
    this.handleViewportExit();
  };

  private onDocPointerOut = (e: PointerEvent): void => {
    if (e.pointerType === 'touch') return;
    if (e.relatedTarget === null) {
      this.handleViewportExit();
    }
  };

  private onWindowBlur = (): void => {
    if (this.activeStroke) {
      this.commitActiveStroke();
    }
    this.handleViewportExit();
  };

  private onVisibilityChange = (): void => {
    if (document.hidden) {
      if (this.activeStroke) {
        this.commitActiveStroke();
      }
      this.handleViewportExit();
    }
  };

  private onGlobalPointerMove = (e: PointerEvent): void => {
    const x = e.clientX;
    const y = e.clientY;

    if (
      e.pointerType !== 'touch' &&
      (x <= 0 || y <= 0 || x >= window.innerWidth || y >= window.innerHeight)
    ) {
      if (this.activeStroke) {
        this.commitActiveStroke();
      }
      this.handleViewportExit();
      return;
    }

    this.cursor.x = x;
    this.cursor.y = y;
    this.cursor.inside = e.pointerType !== 'touch';
    this.physics.setCursorPosition(x, y, false);

    const target = e.target as Element | null;
    this.cursor.overInteractiveUI = Boolean(target?.closest?.('[data-interactive-ui]'));
  };

  private onCanvasPointerDown = (e: PointerEvent): void => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const target = e.target as Element | null;
    if (target?.closest?.('[data-interactive-ui]')) return;

    e.preventDefault();

    try {
      this.inkCanvas.setPointerCapture(e.pointerId);
    } catch {
      // Synthetic pointer events in tests may not have an active capture pointerId
    }

    this.activePointerId = e.pointerId;
    this.cursor.x = e.clientX;
    this.cursor.y = e.clientY;
    this.cursor.inside = e.pointerType !== 'touch';
    this.cursor.overInteractiveUI = false;
    this.physics.setCursorPosition(e.clientX, e.clientY, false);

    this.activeStroke = {
      points: [{ x: e.clientX, y: e.clientY, pressure: e.pointerType === 'pen' ? e.pressure : 0.5 }],
      color: this.activeInkHex,
      size: USER_STROKE_SIZE,
      cachedPath: null,
    };
    this.activeStrokeDirty = true;
    this.sound.playPenTouch(true);
  };

  private onCanvasPointerMove = (e: PointerEvent): void => {
    if (!this.activeStroke || this.activePointerId !== e.pointerId) return;

    if (
      e.pointerType !== 'touch' &&
      (e.clientX <= 0 ||
        e.clientY <= 0 ||
        e.clientX >= window.innerWidth ||
        e.clientY >= window.innerHeight)
    ) {
      this.commitActiveStroke();
      this.handleViewportExit();
      return;
    }

    const events =
      typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [e];
    const samples = events.length > 0 ? events : [e];

    for (const sample of samples) {
      const last = this.activeStroke.points[this.activeStroke.points.length - 1];
      const dist = Math.hypot(sample.clientX - last.x, sample.clientY - last.y);
      if (dist >= 1.1) {
        this.activeStroke.points.push({
          x: sample.clientX,
          y: sample.clientY,
          pressure: sample.pointerType === 'pen' ? sample.pressure : 0.5,
        });
        this.activeStrokeDirty = true;
      }
    }
  };

  private onCanvasPointerUp = (e: PointerEvent): void => {
    if (this.activePointerId !== e.pointerId) return;
    try {
      if (this.inkCanvas.hasPointerCapture(e.pointerId)) {
        this.inkCanvas.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore release errors on synthetic events
    }
    this.commitActiveStroke();
  };

  private commitActiveStroke(): void {
    const stroke = this.activeStroke;
    this.activeStroke = null;
    this.activePointerId = null;
    this.activeStrokeDirty = false;
    if (!stroke || stroke.points.length === 0) return;

    const smoothed = smoothInputPoints(stroke.points);
    const id = `user-stroke-${++this.strokeSeq}`;

    const shellFrac = (this.strokeSeq * 0.61803398875) % 1;
    const orbitRadius =
      CURSOR_FIELD_CONFIG.minOrbitRadius +
      shellFrac * (CURSOR_FIELD_CONFIG.maxOrbitRadius - CURSOR_FIELD_CONFIG.minOrbitRadius);

    const entity: SketchEntity = {
      id,
      source: 'user',
      pieces: [
        {
          color: stroke.color,
          closed: false,
          detailOnly: false,
          size: stroke.size,
          thinning: 0.36,
          taperStart: 5,
          taperEnd: 7,
          worldPoints: smoothed,
          localPath: null,
          localFillPath: null,
          centerOffsetX: 0,
          centerOffsetY: 0,
        },
      ],
      body: null,
      introStartMs: 0,
      introDurationMs: 0,
      progress: 1,
      finalized: false,
      lift: this.physics.getMode() === 'zero' ? 0 : 0.6,
      opacity: 1,
      fadingOut: false,
      orbitRadius,
      orbitDirection: 1,
      boundingRadius: 34,
      ignoredObstacleIds: new Set(),
    };

    this.finalizeEntity(entity, true);
    if (entity.body) {
      this.entities.push(entity);
      this.enforceUserStrokeCap();
      this.sound.playPenTouch(false);
      this.emitCounts();
    }
  }

  private enforceUserStrokeCap(): void {
    let activeUserCount = 0;
    for (const e of this.entities) {
      if (e.source === 'user' && !e.fadingOut) activeUserCount++;
    }
    if (activeUserCount <= MAX_USER_STROKES) return;

    let excess = activeUserCount - MAX_USER_STROKES;
    for (const e of this.entities) {
      if (excess <= 0) break;
      if (e.source === 'user' && !e.fadingOut) {
        e.fadingOut = true;
        excess--;
      }
    }
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      this.undoLastStroke();
      return;
    }

    if (e.metaKey || e.ctrlKey || e.altKey) return;

    switch (e.key.toLowerCase()) {
      case '1':
        this.setMode('zero');
        break;
      case '2':
        this.setMode('gravity');
        break;
      case '3':
        this.setMode('cursor');
        break;
      case 'r':
        this.replayIntro();
        break;
      case 'c':
        this.clearAll();
        break;
      case 'm': {
        const nextMuted = !this.sound.isMuted();
        this.sound.setMuted(nextMuted);
        this.callbacks.onMuteChange?.(nextMuted);
        break;
      }
      default:
        break;
    }
  };

  public handleResize = (): void => {
    const metrics = this.measureMetrics();
    this.renderer.resize(metrics.width, metrics.height, window.devicePixelRatio || 1);
    this.physics.syncBoundsAndObstacles(
      metrics.width,
      metrics.height,
      metrics.obstacles,
      this.entities
    );
  };

  private bindEvents(): void {
    this.inkCanvas.addEventListener('pointerdown', this.onCanvasPointerDown);
    this.inkCanvas.addEventListener('pointermove', this.onCanvasPointerMove);
    this.inkCanvas.addEventListener('pointerup', this.onCanvasPointerUp);
    this.inkCanvas.addEventListener('pointercancel', this.onCanvasPointerUp);

    window.addEventListener('pointermove', this.onGlobalPointerMove, { passive: true });

    // Non-negotiable Instant Viewport Exit listeners (strictly on documentElement / document / window)
    document.documentElement.addEventListener('mouseleave', this.onDocMouseLeave);
    document.addEventListener('pointerout', this.onDocPointerOut);
    window.addEventListener('blur', this.onWindowBlur);
    document.addEventListener('visibilitychange', this.onVisibilityChange);

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('resize', this.handleResize);

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.handleResize());
      this.resizeObserver.observe(document.documentElement);
    }
  }

  private startLoop(): void {
    this.lastFrameMs = performance.now();
    const tick = (nowMs: number) => {
      if (this.disposed) return;

      const dtMs = Math.max(0.1, nowMs - this.lastFrameMs);
      this.lastFrameMs = nowMs;
      const dtSec = Math.min(dtMs / 1000, 0.05);

      const instFps = 1000 / dtMs;
      this.fpsEstimate = this.fpsEstimate * 0.9 + Math.min(instFps, 240) * 0.1;

      // 1. Advance live intro doodle choreography
      const introElapsed = nowMs - this.introOriginMs;
      for (const entity of this.entities) {
        if (entity.source === 'intro' && !entity.finalized) {
          const localElapsed = introElapsed - entity.introStartMs;
          if (localElapsed >= 0) {
            const rawT = localElapsed / Math.max(1, entity.introDurationMs);
            entity.progress = easeOutCubic(rawT);
            if (rawT >= 1) {
              this.finalizeEntity(entity, false);
            }
          }
        }
      }

      // 2. Step 120Hz fixed-timestep physics
      this.physics.step(dtMs, this.entities);

      // 3. Interpolate subtle tactile lift & graceful fade-outs
      const mode = this.physics.getMode();
      const targetLift = mode === 'zero' ? 0 : 1;
      const liftLerp = 1 - Math.exp(-10 * dtSec);

      let removedAny = false;
      for (let i = this.entities.length - 1; i >= 0; i--) {
        const entity = this.entities[i];
        entity.lift += (targetLift - entity.lift) * liftLerp;
        if (Math.abs(entity.lift - targetLift) < 0.002) {
          entity.lift = targetLift;
        }

        if (entity.fadingOut) {
          entity.opacity -= dtSec * 3.2;
          if (entity.opacity <= 0) {
            this.physics.removeEntityBody(entity);
            this.entities.splice(i, 1);
            removedAny = true;
          }
        }
      }
      if (removedAny) {
        this.emitCounts();
      }

      // 4. Rebuild live drawing Path2D only when new samples arrived
      if (this.activeStroke && this.activeStrokeDirty) {
        this.activeStroke.cachedPath = buildStrokePath2D(this.activeStroke.points, {
          size: this.activeStroke.size,
          thinning: 0.36,
          taperStart: 5,
          taperEnd: 4,
          simulatePressure: true,
        });
        this.activeStrokeDirty = false;
      }

      // 5. Render dynamic ink canvas
      this.renderer.renderFrame({
        entities: this.entities,
        activeStroke: this.activeStroke,
        reticle: {
          x: this.cursor.x,
          y: this.cursor.y,
          visible: this.cursor.inside && !this.cursor.overInteractiveUI,
          isDrawing: this.activeStroke !== null,
          color: this.activeInkHex,
        },
      });

      this.rafId = requestAnimationFrame(tick);
    };

    this.rafId = requestAnimationFrame(tick);
  }

  private exposeDebugHook(): void {
    window.__SKETCH_DEBUG__ = {
      getSnapshot: (): DebugSnapshot => {
        let userStrokeCount = 0;
        let introCount = 0;
        const bodies = this.entities
          .filter((e) => !e.fadingOut)
          .map((e) => {
            if (e.source === 'user') userStrokeCount++;
            else introCount++;
            return {
              id: e.id,
              source: e.source,
              x: e.body ? e.body.position.x : 0,
              y: e.body ? e.body.position.y : 0,
              vx: e.body ? e.body.velocity.x : 0,
              vy: e.body ? e.body.velocity.y : 0,
              angle: e.body ? e.body.angle : 0,
              speed: e.body ? e.body.speed : 0,
              finalized: e.finalized,
            };
          });

        return {
          mode: this.physics.getMode(),
          gravity: this.physics.getGravity(),
          attractorActive: this.physics.isAttractorActive(),
          cursor: { x: this.cursor.x, y: this.cursor.y, inside: this.cursor.inside },
          strokeCount: bodies.length,
          userStrokeCount,
          introCount,
          fps: Math.round(this.fpsEstimate),
          bodies,
        };
      },
      setMode: (mode: PhysicsMode) => this.setMode(mode),
    };
  }

  public dispose(): void {
    this.disposed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }

    this.inkCanvas.removeEventListener('pointerdown', this.onCanvasPointerDown);
    this.inkCanvas.removeEventListener('pointermove', this.onCanvasPointerMove);
    this.inkCanvas.removeEventListener('pointerup', this.onCanvasPointerUp);
    this.inkCanvas.removeEventListener('pointercancel', this.onCanvasPointerUp);

    window.removeEventListener('pointermove', this.onGlobalPointerMove);
    document.documentElement.removeEventListener('mouseleave', this.onDocMouseLeave);
    document.removeEventListener('pointerout', this.onDocPointerOut);
    window.removeEventListener('blur', this.onWindowBlur);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('resize', this.handleResize);

    this.resizeObserver?.disconnect();
    this.physics.clearDynamicBodies(this.entities);
    delete window.__SKETCH_DEBUG__;
  }
}
