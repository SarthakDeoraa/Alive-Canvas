import Matter from 'matter-js';
import { generateIntroDoodles } from '../constants/introDoodles';
import { INK_HEX } from '../constants/palette';
import type {
  AppVersion,
  DebugSnapshot,
  FinalizedPiece,
  HeroLayoutMetrics,
  PhysicsMode,
  SketchEntity,
} from '../types/sketch';
import {
  AliveBehavior,
  computeWeightedThrowVelocity,
  type PointerSample,
} from './AliveBehavior';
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

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function easeOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - c, 3);
}

export interface SketchControllerCallbacks {
  onModeChange: (mode: PhysicsMode) => void;
  onVersionChange: (version: AppVersion) => void;
  onCountsChange: (counts: { userCount: number; totalCount: number }) => void;
  onMuteChange?: (muted: boolean) => void;
}

/**
 * Imperative 60-120fps orchestrator supporting BOTH versions:
 * - 'canvas': Interactive fine-liner drawing + Pac-Man draw animation + 3-mode physics
 * - 'alive': Drawing disabled; characters roam autonomously AND are silky draggable & throwable
 */
export class SketchController {
  private inkCanvas: HTMLCanvasElement;
  private renderer: CanvasRenderer;
  private physics: PhysicsWorld;
  private alive: AliveBehavior;
  private sound: SoundEngine;
  private callbacks: SketchControllerCallbacks;
  private measureMetrics: () => HeroLayoutMetrics;

  private appVersion: AppVersion = 'canvas';
  private entities: SketchEntity[] = [];
  private activeStroke: ActiveStrokeRender | null = null;
  private activePointerId: number | null = null;
  private activeStrokeDirty = false;
  private activeInkHex: string = INK_HEX.jet;

  /** Smooth grab & throw state in Alive mode */
  private grabbedEntity: SketchEntity | null = null;
  private grabPointerId: number | null = null;
  private grabOffsetX = 0;
  private grabOffsetY = 0;
  private grabStartX = 0;
  private grabStartY = 0;
  private grabTotalDist = 0;
  private pointerHistory: PointerSample[] = [];

  private rafId: number | null = null;
  private lastFrameMs = 0;
  private introOriginMs = 0;
  private strokeSeq = 0;
  private fpsEstimate = 60;
  private disposed = false;
  private cachedMetrics: HeroLayoutMetrics;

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
    this.alive = new AliveBehavior({
      onBounceImpact: (intensity) => this.sound.playCollisionImpact(intensity),
    });
    this.physics = new PhysicsWorld({
      onCollisionImpact: (intensity) => this.sound.playCollisionImpact(intensity),
    });
    this.renderer = new CanvasRenderer(params.gridCanvas, params.inkCanvas);

    this.cachedMetrics = this.measureMetrics();
    this.cursor.x = this.cachedMetrics.width * 0.5;
    this.cursor.y = this.cachedMetrics.height * 0.5;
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

  public setAppVersion(nextVersion: AppVersion): void {
    if (this.appVersion === nextVersion) return;

    if (this.activeStroke) {
      this.commitActiveStroke();
    }
    if (this.grabbedEntity) {
      this.releaseGrabbedEntity(false);
    }

    this.appVersion = nextVersion;
    this.sound.playModeSwitch(nextVersion === 'alive' ? 'cursor' : 'zero');

    if (nextVersion === 'alive') {
      if (this.physics.getMode() !== 'zero') {
        this.physics.setModeImmediate('zero', this.entities);
        this.callbacks.onModeChange('zero');
      }
      this.cachedMetrics = this.measureMetrics();
      this.alive.initForAlive(this.entities, this.cachedMetrics);
      this.inkCanvas.style.cursor = 'default';
    } else {
      this.alive.reset();
      this.inkCanvas.style.cursor = '';
      for (const e of this.entities) {
        e.isGrabbed = false;
        e.throwActive = false;
        e.squashX = 1;
        e.squashY = 1;
        if (e.animKind === 'pacman') {
          e.moveAngle = 0;
        }
      }
    }

    this.callbacks.onVersionChange(nextVersion);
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
    if (this.appVersion !== 'canvas') return;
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
    if (this.appVersion !== 'canvas') return;
    this.physics.clearDynamicBodies(this.entities);
    this.alive.reset();
    this.entities = [];
    this.activeStroke = null;
    this.activePointerId = null;
    this.grabbedEntity = null;
    this.grabPointerId = null;
    this.emitCounts();
  }

  public replayIntro(): void {
    if (this.grabbedEntity) {
      this.releaseGrabbedEntity(false);
    }
    this.physics.clearDynamicBodies(this.entities);
    this.alive.reset();
    this.entities = [];
    this.activeStroke = null;
    this.activePointerId = null;
    this.setMode('zero', true);
    this.sound.playModeSwitch('zero');
    this.startIntro();
  }

  private startIntro(): void {
    this.cachedMetrics = this.measureMetrics();
    this.physics.syncBoundsAndObstacles(
      this.cachedMetrics.width,
      this.cachedMetrics.height,
      this.cachedMetrics.obstacles,
      this.entities
    );

    const specs = generateIntroDoodles(this.cachedMetrics);
    this.introOriginMs = performance.now();

    for (let i = 0; i < specs.length; i++) {
      const spec = specs[i];
      const pieces: FinalizedPiece[] = spec.pieces.map((p) => ({
        color: p.color,
        fillColor: p.fillColor,
        closed: p.closed ?? false,
        detailOnly: p.detailOnly ?? false,
        partRole: p.partRole,
        size: p.size,
        thinning: p.thinning ?? 0.24,
        taperStart: p.taperStart ?? 2,
        taperEnd: p.taperEnd ?? 3,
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
        animKind: spec.animKind,
        proceduralRadius: spec.proceduralRadius,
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
        boundingRadius: 48,
        ignoredObstacleIds: new Set(),
        animPhase: i * 0.7,
        facing: 1,
        moveAngle: 0,
        squashX: 1,
        squashY: 1,
        roamVx: 0,
        roamVy: 0,
        roamTimer: 1.0,
        blinkCooldown: 1.5 + i * 0.4,
        isBlinking: false,
        lookDx: -1,
        lookDy: 0,
        isGrabbed: false,
        throwActive: false,
        throwVx: 0,
        throwVy: 0,
        throwAngVel: 0,
      });
    }

    this.emitCounts();
  }

  private finalizeEntity(entity: SketchEntity, simulatePressure: boolean): void {
    if (entity.finalized) return;
    entity.finalized = true;
    entity.progress = 1;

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

    if (this.appVersion === 'alive' && entity.source === 'intro') {
      const a = Math.random() * Math.PI * 2;
      entity.roamVx = Math.cos(a) * 95;
      entity.roamVy = Math.sin(a) * 95;
    }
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
   * Releases any currently grabbed character in Alive mode, smoothly launching it
   * using the recency-weighted release velocity buffer.
   */
  private releaseGrabbedEntity(allowThrow = true): void {
    const entity = this.grabbedEntity;
    const pointerId = this.grabPointerId;
    this.grabbedEntity = null;
    this.grabPointerId = null;

    if (pointerId !== null) {
      try {
        if (this.inkCanvas.hasPointerCapture(pointerId)) {
          this.inkCanvas.releasePointerCapture(pointerId);
        }
      } catch {
        // Ignore synthetic release errors
      }
    }

    if (this.appVersion === 'alive') {
      this.inkCanvas.style.cursor = 'default';
    }

    if (!entity || !entity.body) {
      this.pointerHistory = [];
      return;
    }

    entity.isGrabbed = false;
    const mode = this.physics.getMode();

    if (!allowThrow) {
      this.pointerHistory = [];
      return;
    }

    // Short tap without meaningful drag -> playful startled hop!
    if (this.grabTotalDist < 8) {
      if (mode === 'zero') {
        this.alive.pokeEntity(entity, this.grabStartX, this.grabStartY);
      } else {
        Matter.Body.setVelocity(entity.body, {
          x: (Math.random() - 0.5) * 4,
          y: -6.5,
        });
      }
      this.sound.playPenTouch(false);
      this.pointerHistory = [];
      return;
    }

    const { vx, vy } = computeWeightedThrowVelocity(
      this.pointerHistory,
      performance.now(),
      1650
    );
    this.pointerHistory = [];

    if (mode === 'zero') {
      // Smooth ballistic glide, elastic bounces, character bumps, & zero-snap roam resume
      this.alive.launchEntity(entity, vx, vy);
    } else {
      // Direct silky injection into 120Hz Matter.js world (Gravity / Cursor Gravity)
      Matter.Body.setVelocity(entity.body, {
        x: clamp(vx / 120, -14, 14),
        y: clamp(vy / 120, -14, 14),
      });
      Matter.Body.setAngularVelocity(
        entity.body,
        clamp(vx * 0.000075, -0.095, 0.095)
      );
    }

    this.sound.playPenTouch(false);
  }

  /**
   * Non-negotiable Instant Exit-to-No-Gravity handler.
   * Executes synchronously inside the exit event callback with zero frame lag.
   */
  private handleViewportExit = (): void => {
    this.cursor.inside = false;
    this.cursor.overInteractiveUI = false;

    if (this.grabbedEntity) {
      this.releaseGrabbedEntity(true);
    }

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

    // Tactile hover grab cue in Alive mode (zero React re-renders!)
    if (this.appVersion === 'alive' && !this.grabbedEntity) {
      if (this.cursor.overInteractiveUI) {
        this.inkCanvas.style.cursor = 'default';
      } else {
        const hoverHit = this.alive.pickEntityAt(x, y, this.entities);
        this.inkCanvas.style.cursor = hoverHit ? 'grab' : 'default';
      }
    }
  };

  private onCanvasPointerDown = (e: PointerEvent): void => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const target = e.target as Element | null;
    if (target?.closest?.('[data-interactive-ui]')) return;

    e.preventDefault();

    // ALIVE MODE: Drawing disabled — grab, drag, and throw characters smoothly!
    if (this.appVersion === 'alive') {
      const hit = this.alive.pickEntityAt(e.clientX, e.clientY, this.entities);
      if (!hit || !hit.body) return;

      try {
        this.inkCanvas.setPointerCapture(e.pointerId);
      } catch {
        // Synthetic pointer events in tests may not support capture
      }

      this.grabbedEntity = hit;
      this.grabPointerId = e.pointerId;
      this.grabOffsetX = hit.body.position.x - e.clientX;
      this.grabOffsetY = hit.body.position.y - e.clientY;
      this.grabStartX = e.clientX;
      this.grabStartY = e.clientY;
      this.grabTotalDist = 0;

      hit.isGrabbed = true;
      hit.throwActive = false;
      hit.throwVx = 0;
      hit.throwVy = 0;
      hit.squashX = 1.09;
      hit.squashY = 0.92;

      this.pointerHistory = [{ x: e.clientX, y: e.clientY, tMs: performance.now() }];
      this.inkCanvas.style.cursor = 'grabbing';
      this.sound.playPenTouch(true);
      return;
    }

    // CANVAS MODE: Interactive fine-liner freehand drawing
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
    // Active character drag in Alive mode
    if (this.grabbedEntity && this.grabPointerId === e.pointerId) {
      if (
        e.pointerType !== 'touch' &&
        (e.clientX <= 0 ||
          e.clientY <= 0 ||
          e.clientX >= window.innerWidth ||
          e.clientY >= window.innerHeight)
      ) {
        this.handleViewportExit();
        return;
      }

      const events =
        typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [e];
      const samples = events.length > 0 ? events : [e];
      const nowMs = performance.now();

      for (const sample of samples) {
        const prev = this.pointerHistory[this.pointerHistory.length - 1];
        if (prev) {
          this.grabTotalDist += Math.hypot(sample.clientX - prev.x, sample.clientY - prev.y);
        }
        this.pointerHistory.push({
          x: sample.clientX,
          y: sample.clientY,
          tMs: nowMs,
        });
      }

      // Prune history older than 140ms to keep ring buffer tiny
      const cutoff = nowMs - 140;
      while (this.pointerHistory.length > 2 && this.pointerHistory[0].tMs < cutoff) {
        this.pointerHistory.shift();
      }
      return;
    }

    // Active freehand drawing in Canvas mode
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
    if (this.grabbedEntity && this.grabPointerId === e.pointerId) {
      this.releaseGrabbedEntity(true);
      return;
    }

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
      animPhase: 0,
      facing: 1,
      moveAngle: 0,
      squashX: 1,
      squashY: 1,
      roamVx: 0,
      roamVy: 0,
      roamTimer: 1.2,
      blinkCooldown: 3,
      isBlinking: false,
      lookDx: 1,
      lookDy: 0,
      isGrabbed: false,
      throwActive: false,
      throwVx: 0,
      throwVy: 0,
      throwAngVel: 0,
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
      case 'v':
        this.setAppVersion(this.appVersion === 'canvas' ? 'alive' : 'canvas');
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
    this.cachedMetrics = this.measureMetrics();
    this.renderer.resize(
      this.cachedMetrics.width,
      this.cachedMetrics.height,
      window.devicePixelRatio || 1
    );
    this.physics.syncBoundsAndObstacles(
      this.cachedMetrics.width,
      this.cachedMetrics.height,
      this.cachedMetrics.obstacles,
      this.entities
    );
  };

  private bindEvents(): void {
    this.inkCanvas.addEventListener('pointerdown', this.onCanvasPointerDown);
    this.inkCanvas.addEventListener('pointermove', this.onCanvasPointerMove);
    this.inkCanvas.addEventListener('pointerup', this.onCanvasPointerUp);
    this.inkCanvas.addEventListener('pointercancel', this.onCanvasPointerUp);

    window.addEventListener('pointermove', this.onGlobalPointerMove, { passive: true });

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

      const mode = this.physics.getMode();

      // 2. Step 120Hz Matter.js physics (active always in Canvas or when Gravity/Cursor is active)
      if (this.appVersion === 'canvas' || mode !== 'zero') {
        this.physics.step(dtMs, this.entities);
      }

      // 3. Critically-damped smooth spring tracking for a grabbed character in Alive mode
      if (this.grabbedEntity && this.grabbedEntity.body) {
        const body = this.grabbedEntity.body;
        const padX = 42;
        const padTop = 76;
        const padBot = 94;
        const targetX = clamp(
          this.cursor.x + this.grabOffsetX,
          padX,
          Math.max(padX + 10, this.cachedMetrics.width - padX)
        );
        const targetY = clamp(
          this.cursor.y + this.grabOffsetY,
          padTop,
          Math.max(padTop + 10, this.cachedMetrics.height - padBot)
        );

        const follow = 1 - Math.exp(-34 * dtSec);
        const prevX = body.position.x;
        const prevY = body.position.y;
        const nextX = prevX + (targetX - prevX) * follow;
        const nextY = prevY + (targetY - prevY) * follow;

        // Smooth inertial tilt proportional to horizontal drag speed
        const dragVx = (nextX - prevX) / Math.max(dtSec, 0.004);
        const targetAngle = clamp(dragVx * 0.00046, -0.34, 0.34);
        const tiltFollow = 1 - Math.exp(-16 * dtSec);
        const angleDiff = Math.atan2(
          Math.sin(targetAngle - body.angle),
          Math.cos(targetAngle - body.angle)
        );

        Matter.Body.setPosition(body, { x: nextX, y: nextY });
        Matter.Body.setVelocity(body, { x: 0, y: 0 });
        Matter.Body.setAngle(body, body.angle + angleDiff * tiltFollow);
        Matter.Body.setAngularVelocity(body, 0);
      }

      // 4. Step live idle animations + Alive autonomous roaming & smooth thrown coasting
      this.alive.update({
        dtSec,
        appVersion: this.appVersion,
        physicsMode: mode,
        entities: this.entities,
        metrics: this.cachedMetrics,
      });

      // 5. Interpolate tactile lift (lifted in Gravity/Cursor OR while grabbed/thrown!) & fade-outs
      const liftLerp = 1 - Math.exp(-10 * dtSec);
      let removedAny = false;

      for (let i = this.entities.length - 1; i >= 0; i--) {
        const entity = this.entities[i];
        const targetLift =
          mode !== 'zero' || entity.isGrabbed || entity.throwActive ? 1 : 0;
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

      // 6. Rebuild live drawing Path2D only when new samples arrived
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

      // 7. Render dynamic ink canvas
      this.renderer.renderFrame({
        entities: this.entities,
        activeStroke: this.activeStroke,
        pellets: this.alive.pellets,
        particles: this.alive.particles,
        reticle: {
          x: this.cursor.x,
          y: this.cursor.y,
          visible:
            this.appVersion === 'canvas' &&
            this.cursor.inside &&
            !this.cursor.overInteractiveUI,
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
              animKind: e.animKind,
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
          appVersion: this.appVersion,
          canDraw: this.appVersion === 'canvas',
          grabbedId: this.grabbedEntity?.id ?? null,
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
      setAppVersion: (version: AppVersion) => this.setAppVersion(version),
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
