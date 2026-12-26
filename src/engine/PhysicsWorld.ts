import Matter from 'matter-js';
import type {
  PhysicsMode,
  RawPoint,
  SketchEntity,
  StaticObstacleRect,
} from '../types/sketch';
import { preparePhysicsPolyline } from './StrokeGeometry';

const FIXED_DT_MS = 1000 / 120; // 120Hz internal physics stepping
const MAX_SUBSTEPS = 4;
const WALL_THICKNESS = 100;

export const COLLISION_CATEGORY = {
  WALL: 0x0001,
  UI: 0x0002,
  STROKE: 0x0004,
} as const;

export const CURSOR_FIELD_CONFIG = {
  coreRadius: 74, // Serene clear eye around the cursor
  minOrbitRadius: 102,
  maxOrbitRadius: 222,
  pullStrength: 0.0021,
  repelStrength: 0.0048,
  swirlTargetSpeed: 2.35,
  swirlGain: 0.00055,
  pairwiseGain: 0.0011,
  maxLinearSpeed: 13.5,
  maxAngularSpeed: 0.11,
} as const;

export interface BodyBuildResult {
  body: Matter.Body;
  boundingRadius: number;
}

export interface PhysicsWorldCallbacks {
  onCollisionImpact?: (intensity: number) => void;
}

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967295;
}

/**
 * Pure orbital force computation exported for deterministic unit testing
 * and exact reuse inside the 120Hz Matter.js physics step.
 */
export function computeCursorOrbitalForce(params: {
  bodyX: number;
  bodyY: number;
  bodyVx: number;
  bodyVy: number;
  bodyMass: number;
  cursorX: number;
  cursorY: number;
  preferredOrbitRadius: number;
  orbitDirection: 1 | -1;
}): { fx: number; fy: number } {
  const {
    bodyX,
    bodyY,
    bodyVx,
    bodyVy,
    bodyMass,
    cursorX,
    cursorY,
    preferredOrbitRadius,
    orbitDirection,
  } = params;

  const dx = cursorX - bodyX;
  const dy = cursorY - bodyY;
  const dist = Math.hypot(dx, dy);

  // Unit vector pointing FROM body TOWARD cursor
  const safeDist = dist < 1e-3 ? 1 : dist;
  const ux = dist < 1e-3 ? 1 : dx / safeDist;
  const uy = dist < 1e-3 ? 0 : dy / safeDist;

  // Tangent vector perpendicular to radial vector
  const tx = -uy * orbitDirection;
  const ty = ux * orbitDirection;

  let radialAccel = 0;

  if (dist < CURSOR_FIELD_CONFIG.coreRadius) {
    // Inside inner eye-of-the-storm: smooth outward repulsion keeps cursor space clear
    const ratio = 1 - dist / CURSOR_FIELD_CONFIG.coreRadius;
    radialAccel = -CURSOR_FIELD_CONFIG.repelStrength * Math.pow(ratio, 1.35);
  } else if (dist > preferredOrbitRadius) {
    // Outside individual orbit shell: smooth inward attraction tapering to 0 at shell
    const excess = (dist - preferredOrbitRadius) / 250;
    const clamped = Math.min(excess, 1.45);
    radialAccel = CURSOR_FIELD_CONFIG.pullStrength * clamped;
  } else {
    // Cushion band between coreRadius and preferredOrbitRadius: gentle centering breath
    const span = Math.max(1, preferredOrbitRadius - CURSOR_FIELD_CONFIG.coreRadius);
    const t = (preferredOrbitRadius - dist) / span; // 0 at shell, 1 at core edge
    radialAccel = -CURSOR_FIELD_CONFIG.pullStrength * 0.42 * t;
  }

  // Stabilized tangential orbital swirl (velocity-matched so orbits stay calm & hypnotic)
  const currentTanSpeed = bodyVx * tx + bodyVy * ty;
  const shellDelta = (dist - preferredOrbitRadius) / 270;
  const swirlEnvelope = Math.exp(-shellDelta * shellDelta);
  const targetTanSpeed =
    CURSOR_FIELD_CONFIG.swirlTargetSpeed * (0.65 + 0.35 * swirlEnvelope);
  const tanAccel =
    (targetTanSpeed - currentTanSpeed) * CURSOR_FIELD_CONFIG.swirlGain * (0.35 + 0.65 * swirlEnvelope);

  // Mild radial velocity damping near orbit shell to prevent rubber-band oscillation
  const currentRadSpeed = bodyVx * ux + bodyVy * uy;
  const radialDamp = -currentRadSpeed * 0.00038 * swirlEnvelope;

  const totalRadial = radialAccel + radialDamp;

  return {
    fx: (ux * totalRadial + tx * tanAccel) * bodyMass,
    fy: (uy * totalRadial + ty * tanAccel) * bodyMass,
  };
}

export class PhysicsWorld {
  public readonly engine: Matter.Engine;
  private mode: PhysicsMode = 'zero';
  private accumulatorMs = 0;
  private width = 1440;
  private height = 900;

  private walls: Matter.Body[] = [];
  private uiObstacles: Array<{ id: string; body: Matter.Body; rect: StaticObstacleRect }> = [];
  private trackedEntities = new Set<SketchEntity>();

  private cursorTarget = { x: 720, y: 450 };
  private cursorSmoothed = { x: 720, y: 450 };
  private cursorAttractorActive = false;

  private callbacks: PhysicsWorldCallbacks;

  constructor(callbacks: PhysicsWorldCallbacks = {}) {
    this.callbacks = callbacks;
    this.engine = Matter.Engine.create({
      positionIterations: 8,
      velocityIterations: 6,
      constraintIterations: 2,
    });
    this.engine.gravity.x = 0;
    this.engine.gravity.y = 0;
    this.engine.gravity.scale = 0.001;

    Matter.Events.on(this.engine, 'collisionStart', (event) => {
      if (this.mode !== 'gravity' || !this.callbacks.onCollisionImpact) return;
      let maxSpeed = 0;
      for (const pair of event.pairs) {
        const va = pair.bodyA.velocity;
        const vb = pair.bodyB.velocity;
        const rel = Math.hypot(va.x - vb.x, va.y - vb.y);
        if (rel > maxSpeed) maxSpeed = rel;
      }
      if (maxSpeed > 2.2) {
        const intensity = Math.min(1, (maxSpeed - 2.0) / 10);
        this.callbacks.onCollisionImpact(intensity);
      }
    });
  }

  public getMode(): PhysicsMode {
    return this.mode;
  }

  public isAttractorActive(): boolean {
    return this.cursorAttractorActive;
  }

  public getGravity(): { x: number; y: number } {
    return { x: this.engine.gravity.x, y: this.engine.gravity.y };
  }

  public getSmoothedCursor(): { x: number; y: number } {
    return { x: this.cursorSmoothed.x, y: this.cursorSmoothed.y };
  }

  public setCursorPosition(x: number, y: number, snap = false): void {
    this.cursorTarget.x = x;
    this.cursorTarget.y = y;
    if (snap) {
      this.cursorSmoothed.x = x;
      this.cursorSmoothed.y = y;
    }
  }

  /**
   * Synchronous, zero-frame-delay mode switch.
   * When switching to 'zero', gravity and attractor forces are cut to strictly 0
   * immediately on the exact call frame.
   */
  public setModeImmediate(nextMode: PhysicsMode, entities?: Iterable<SketchEntity>): void {
    const prevMode = this.mode;
    this.mode = nextMode;
    const list = entities ?? this.trackedEntities;

    if (nextMode === 'zero') {
      // Exact-frame cut of all gravitational & attractor forces
      this.engine.gravity.x = 0;
      this.engine.gravity.y = 0;
      this.cursorAttractorActive = false;

      for (const entity of list) {
        if (!entity.body) continue;
        entity.body.frictionAir = 0.09;
      }
      return;
    }

    if (nextMode === 'gravity') {
      this.engine.gravity.x = 0;
      this.engine.gravity.y = 1.42;
      this.cursorAttractorActive = false;

      for (const entity of list) {
        if (!entity.body) continue;
        entity.body.frictionAir = 0.0085;
        this.refreshEntityObstacleMask(entity);

        // Give calm resting strokes a tiny organic asymmetric nudge when gravity kicks on
        if (prevMode !== 'gravity' && entity.body.speed < 0.4) {
          const seed = hashString(entity.id);
          Matter.Body.setAngularVelocity(
            entity.body,
            entity.body.angularVelocity + (seed - 0.5) * 0.022
          );
          Matter.Body.setVelocity(entity.body, {
            x: entity.body.velocity.x + (seed - 0.5) * 0.55,
            y: entity.body.velocity.y + 0.25,
          });
        }
      }
      return;
    }

    // Cursor Gravity
    this.engine.gravity.x = 0;
    this.engine.gravity.y = 0;
    this.cursorAttractorActive = true;
    this.cursorSmoothed.x = this.cursorTarget.x;
    this.cursorSmoothed.y = this.cursorTarget.y;

    for (const entity of list) {
      if (!entity.body) continue;
      entity.body.frictionAir = 0.036;
      this.refreshEntityObstacleMask(entity);
    }
  }

  /**
   * Playful upward impulse when clicking the Hero CTA while already in Gravity mode.
   */
  public giveGentleToss(entities: SketchEntity[]): void {
    for (const entity of entities) {
      if (!entity.body) continue;
      const seed = hashString(entity.id + String(Math.round(entity.body.position.x)));
      Matter.Body.setVelocity(entity.body, {
        x: (seed - 0.5) * 6.5,
        y: -(7.2 + seed * 4.8),
      });
      Matter.Body.setAngularVelocity(entity.body, (seed - 0.5) * 0.09);
    }
  }

  /**
   * Builds a strictly convex capsule-chain compound Matter.Body from one or more
   * freehand stroke pieces. Immune to concave self-intersection glitches & thin-line tunneling.
   */
  public createStrokeBody(
    pieces: Array<{ points: RawPoint[]; size: number }>,
    id: string
  ): BodyBuildResult | null {
    const parts: Matter.Body[] = [];
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;

    for (const piece of pieces) {
      if (piece.points.length === 0) continue;

      for (const p of piece.points) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }

      const thickness = Math.max(piece.size * 1.35, 11);
      const poly = preparePhysicsPolyline(piece.points, 5.5, 16);

      if (poly.length <= 1) {
        parts.push(
          Matter.Bodies.circle(poly[0].x, poly[0].y, thickness * 0.55, {
            density: 0.0018,
          })
        );
        continue;
      }

      let pieceHasSegments = false;
      for (let i = 0; i < poly.length - 1; i++) {
        const a = poly[i];
        const b = poly[i + 1];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const len = Math.hypot(dx, dy);
        if (len < 2) continue;

        pieceHasSegments = true;
        const mx = (a.x + b.x) * 0.5;
        const my = (a.y + b.y) * 0.5;
        const angle = Math.atan2(dy, dx);
        const capWidth = len + thickness * 0.52;
        const chamferRadius = Math.min(thickness * 0.44, capWidth * 0.25);

        parts.push(
          Matter.Bodies.rectangle(mx, my, capWidth, thickness, {
            angle,
            chamfer: chamferRadius > 1 ? { radius: chamferRadius } : undefined,
            density: 0.0018,
          })
        );
      }

      if (!pieceHasSegments) {
        parts.push(
          Matter.Bodies.circle(poly[0].x, poly[0].y, thickness * 0.55, {
            density: 0.0018,
          })
        );
      }
    }

    if (parts.length === 0) return null;

    const airFriction =
      this.mode === 'zero' ? 0.09 : this.mode === 'cursor' ? 0.036 : 0.0085;

    const body = Matter.Body.create({
      parts,
      label: id,
      friction: 0.26,
      frictionStatic: 0.42,
      restitution: 0.36,
      frictionAir: airFriction,
      collisionFilter: {
        category: COLLISION_CATEGORY.STROKE,
        mask:
          COLLISION_CATEGORY.WALL |
          COLLISION_CATEGORY.UI |
          COLLISION_CATEGORY.STROKE,
      },
    });

    const boundingRadius = Math.max(
      18,
      Math.hypot(maxX - minX, maxY - minY) * 0.5
    );

    return { body, boundingRadius };
  }

  public addEntityBody(entity: SketchEntity): void {
    if (!entity.body) return;
    this.trackedEntities.add(entity);
    this.refreshEntityObstacleMask(entity);
    Matter.Composite.add(this.engine.world, entity.body);
  }

  public removeEntityBody(entity: SketchEntity): void {
    this.trackedEntities.delete(entity);
    if (entity.body) {
      Matter.Composite.remove(this.engine.world, entity.body);
    }
  }

  public clearDynamicBodies(entities: SketchEntity[]): void {
    for (const entity of entities) {
      if (entity.body) {
        Matter.Composite.remove(this.engine.world, entity.body);
      }
    }
    this.trackedEntities.clear();
  }

  /**
   * Rebuilds viewport boundaries and static UI shelves (CTA pill + bottom dock)
   * on resize, keeping every doodle neatly contained within the new viewport.
   */
  public syncBoundsAndObstacles(
    width: number,
    height: number,
    obstacles: StaticObstacleRect[],
    entities: SketchEntity[]
  ): void {
    this.width = Math.max(320, width);
    this.height = Math.max(320, height);

    if (this.walls.length > 0) {
      Matter.Composite.remove(this.engine.world, this.walls);
    }
    if (this.uiObstacles.length > 0) {
      Matter.Composite.remove(
        this.engine.world,
        this.uiObstacles.map((o) => o.body)
      );
    }

    const wallOpts: Matter.IChamferableBodyDefinition = {
      isStatic: true,
      restitution: 0.35,
      friction: 0.32,
      collisionFilter: {
        category: COLLISION_CATEGORY.WALL,
        mask: COLLISION_CATEGORY.STROKE,
      },
    };

    const floorY = this.height - 4;
    const t = WALL_THICKNESS;

    this.walls = [
      // Bottom drafting border
      Matter.Bodies.rectangle(this.width * 0.5, floorY + t * 0.5, this.width + t * 2, t, {
        ...wallOpts,
        label: 'wall-bottom',
      }),
      // Top boundary
      Matter.Bodies.rectangle(this.width * 0.5, -t * 0.5, this.width + t * 2, t, {
        ...wallOpts,
        label: 'wall-top',
      }),
      // Left boundary
      Matter.Bodies.rectangle(-t * 0.5, this.height * 0.5, t, this.height + t * 2, {
        ...wallOpts,
        label: 'wall-left',
      }),
      // Right boundary
      Matter.Bodies.rectangle(this.width + t * 0.5, this.height * 0.5, t, this.height + t * 2, {
        ...wallOpts,
        label: 'wall-right',
      }),
    ];

    Matter.Composite.add(this.engine.world, this.walls);

    this.uiObstacles = obstacles
      .filter((r) => r.width > 8 && r.height > 8)
      .map((rect) => {
        const chamferR = Math.min(rect.radius, rect.height * 0.48, rect.width * 0.48);
        const body = Matter.Bodies.rectangle(
          rect.x + rect.width * 0.5,
          rect.y + rect.height * 0.5,
          rect.width,
          rect.height,
          {
            isStatic: true,
            restitution: 0.34,
            friction: 0.28,
            label: `ui-${rect.id}`,
            chamfer: chamferR > 1 ? { radius: chamferR } : undefined,
            collisionFilter: {
              category: COLLISION_CATEGORY.UI,
              mask: COLLISION_CATEGORY.STROKE,
            },
          }
        );
        return { id: rect.id, body, rect };
      });

    if (this.uiObstacles.length > 0) {
      Matter.Composite.add(
        this.engine.world,
        this.uiObstacles.map((o) => o.body)
      );
    }

    // Clamp any strokes back inside the resized viewport safely
    const pad = 28;
    for (const entity of entities) {
      if (!entity.body) continue;
      const clampedX = Math.max(pad, Math.min(this.width - pad, entity.body.position.x));
      const clampedY = Math.max(pad, Math.min(floorY - pad, entity.body.position.y));
      if (clampedX !== entity.body.position.x || clampedY !== entity.body.position.y) {
        Matter.Body.setPosition(entity.body, { x: clampedX, y: clampedY });
        Matter.Body.setVelocity(entity.body, { x: 0, y: 0 });
      }
      this.refreshEntityObstacleMask(entity);
    }
  }

  /**
   * Prevents violent spawn ejection if a stroke starts overlapping a static UI obstacle:
   * temporarily excludes COLLISION_CATEGORY.UI until the stroke's bounds clear all UI rects.
   */
  private refreshEntityObstacleMask(entity: SketchEntity): void {
    if (!entity.body) return;
    const b = entity.body.bounds;
    let overlappingAnyUI = false;

    for (const obs of this.uiObstacles) {
      const ob = obs.body.bounds;
      const overlaps =
        b.min.x < ob.max.x + 2 &&
        b.max.x > ob.min.x - 2 &&
        b.min.y < ob.max.y + 2 &&
        b.max.y > ob.min.y - 2;
      if (overlaps) {
        overlappingAnyUI = true;
        break;
      }
    }

    entity.body.collisionFilter.mask = overlappingAnyUI
      ? COLLISION_CATEGORY.WALL | COLLISION_CATEGORY.STROKE
      : COLLISION_CATEGORY.WALL | COLLISION_CATEGORY.UI | COLLISION_CATEGORY.STROKE;
  }

  /**
   * Advances simulation using a frame-rate-independent 120Hz fixed-timestep accumulator.
   */
  public step(deltaMs: number, entities: SketchEntity[]): void {
    const clampedDelta = Math.min(Math.max(deltaMs, 0), 50);
    this.accumulatorMs += clampedDelta;

    let substeps = 0;
    while (this.accumulatorMs >= FIXED_DT_MS && substeps < MAX_SUBSTEPS) {
      this.stepSingleFixed(FIXED_DT_MS, entities);
      this.accumulatorMs -= FIXED_DT_MS;
      substeps++;
    }
  }

  private stepSingleFixed(dtMs: number, entities: SketchEntity[]): void {
    const dtSec = dtMs / 1000;

    if (this.mode === 'zero') {
      // Smooth exponential coast to a serene rest (zero gravity, zero attractor)
      const velDecay = Math.exp(-6.8 * dtSec);
      const angDecay = Math.exp(-7.8 * dtSec);
      let anyMoving = false;

      for (const entity of entities) {
        const body = entity.body;
        if (!body) continue;
        const speed = body.speed;
        const ang = Math.abs(body.angularVelocity);

        if (speed > 0.035 || ang > 0.002) {
          anyMoving = true;
          Matter.Body.setVelocity(body, {
            x: body.velocity.x * velDecay,
            y: body.velocity.y * velDecay,
          });
          Matter.Body.setAngularVelocity(body, body.angularVelocity * angDecay);
        } else if (speed > 0 || ang > 0) {
          Matter.Body.setVelocity(body, { x: 0, y: 0 });
          Matter.Body.setAngularVelocity(body, 0);
        }
      }

      if (anyMoving) {
        Matter.Engine.update(this.engine, dtMs);
      }
      return;
    }

    if (this.mode === 'cursor' && this.cursorAttractorActive) {
      // Smooth spring-lagged cursor attractor for velvet-smooth trails
      const follow = 1 - Math.exp(-18 * dtSec);
      this.cursorSmoothed.x += (this.cursorTarget.x - this.cursorSmoothed.x) * follow;
      this.cursorSmoothed.y += (this.cursorTarget.y - this.cursorSmoothed.y) * follow;

      const activeBodies: SketchEntity[] = [];
      for (const entity of entities) {
        if (entity.body && !entity.isGrabbed) activeBodies.push(entity);
      }

      // 1) Individual orbital shell + exclusion core + stabilized tangential swirl
      for (const entity of activeBodies) {
        const body = entity.body!;
        const { fx, fy } = computeCursorOrbitalForce({
          bodyX: body.position.x,
          bodyY: body.position.y,
          bodyVx: body.velocity.x,
          bodyVy: body.velocity.y,
          bodyMass: body.mass,
          cursorX: this.cursorSmoothed.x,
          cursorY: this.cursorSmoothed.y,
          preferredOrbitRadius: entity.orbitRadius,
          orbitDirection: entity.orbitDirection,
        });
        Matter.Body.applyForce(body, body.position, { x: fx, y: fy });
      }

      // 2) Soft pairwise personal-space repulsion to prevent ugly clumping
      for (let i = 0; i < activeBodies.length; i++) {
        const a = activeBodies[i];
        const ba = a.body!;
        for (let j = i + 1; j < activeBodies.length; j++) {
          const b = activeBodies[j];
          const bb = b.body!;
          const dx = bb.position.x - ba.position.x;
          const dy = bb.position.y - ba.position.y;
          const dist = Math.hypot(dx, dy);
          const desired = Math.min((a.boundingRadius + b.boundingRadius) * 0.85, 132);
          if (dist > 0.5 && dist < desired) {
            const push = ((desired - dist) / desired) * CURSOR_FIELD_CONFIG.pairwiseGain;
            const nx = dx / dist;
            const ny = dy / dist;
            Matter.Body.applyForce(ba, ba.position, {
              x: -nx * push * ba.mass,
              y: -ny * push * ba.mass,
            });
            Matter.Body.applyForce(bb, bb.position, {
              x: nx * push * bb.mass,
              y: ny * push * bb.mass,
            });
          }
        }
      }
    }

    // Re-enable UI shelf collision once any initially-overlapping body clears UI bounds
    for (const entity of entities) {
      if (
        entity.body &&
        ((entity.body.collisionFilter.mask ?? 0) & COLLISION_CATEGORY.UI) === 0
      ) {
        this.refreshEntityObstacleMask(entity);
      }
    }

    Matter.Engine.update(this.engine, dtMs);

    // Velocity & angular velocity safety clamps for guaranteed zero jitter/explosion
    for (const entity of entities) {
      const body = entity.body;
      if (!body) continue;

      if (body.speed > CURSOR_FIELD_CONFIG.maxLinearSpeed) {
        const s = CURSOR_FIELD_CONFIG.maxLinearSpeed / body.speed;
        Matter.Body.setVelocity(body, {
          x: body.velocity.x * s,
          y: body.velocity.y * s,
        });
      }
      if (Math.abs(body.angularVelocity) > CURSOR_FIELD_CONFIG.maxAngularSpeed) {
        Matter.Body.setAngularVelocity(
          body,
          Math.sign(body.angularVelocity) * CURSOR_FIELD_CONFIG.maxAngularSpeed
        );
      }
    }
  }
}
