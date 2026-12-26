import Matter from 'matter-js';
import { GRID_THEME } from '../constants/palette';
import type {
  AppVersion,
  HeroLayoutMetrics,
  MotionParticle,
  PhysicsMode,
  RoamPellet,
  SketchEntity,
} from '../types/sketch';

const CARDINAL_DIRS: Array<{ dx: number; dy: number; angle: number }> = [
  { dx: 1, dy: 0, angle: 0 },
  { dx: 0, dy: 1, angle: Math.PI / 2 },
  { dx: -1, dy: 0, angle: Math.PI },
  { dx: 0, dy: -1, angle: -Math.PI / 2 },
];

export interface PointerSample {
  x: number;
  y: number;
  tMs: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function seededRand(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

/**
 * Computes a silky, spike-free recency-weighted release velocity (px/sec)
 * from the last ~95ms of pointer samples.
 */
export function computeWeightedThrowVelocity(
  samples: PointerSample[],
  nowMs: number,
  maxSpeed = 1650
): { vx: number; vy: number } {
  if (samples.length < 2) return { vx: 0, vy: 0 };

  const last = samples[samples.length - 1];
  const pauseMs = nowMs - last.tMs;
  // If the user paused motionless before releasing, smoothly damp release velocity
  if (pauseMs > 110) return { vx: 0, vy: 0 };
  const pauseFactor = pauseMs > 45 ? Math.max(0, 1 - (pauseMs - 45) / 65) : 1;

  // Keep samples within the trailing 95ms window
  const cutoff = last.tMs - 95;
  const recent = samples.filter((s) => s.tMs >= cutoff);
  const windowSamples = recent.length >= 2 ? recent : samples.slice(-2);

  let sumVx = 0;
  let sumVy = 0;
  let weightTotal = 0;

  for (let i = 1; i < windowSamples.length; i++) {
    const a = windowSamples[i - 1];
    const b = windowSamples[i];
    const dtSec = (b.tMs - a.tMs) / 1000;
    if (dtSec < 0.001) continue;

    const segVx = (b.x - a.x) / dtSec;
    const segVy = (b.y - a.y) / dtSec;
    // Linearly weight newer segments higher for responsive flick feel
    const recencyWeight = 0.35 + 0.65 * (i / (windowSamples.length - 1));
    sumVx += segVx * recencyWeight;
    sumVy += segVy * recencyWeight;
    weightTotal += recencyWeight;
  }

  if (weightTotal <= 0) return { vx: 0, vy: 0 };

  let vx = (sumVx / weightTotal) * pauseFactor;
  let vy = (sumVy / weightTotal) * pauseFactor;

  const speed = Math.hypot(vx, vy);
  if (speed > maxSpeed) {
    const s = maxSpeed / speed;
    vx *= s;
    vy *= s;
  }

  return { vx, vy };
}

export interface AliveBehaviorCallbacks {
  onBounceImpact?: (intensity: number) => void;
}

/**
 * Pure frame-rate-independent animation, autonomous roaming, and smooth Alive-mode
 * drag/throw/bounce/bump engine.
 */
export class AliveBehavior {
  public pellets: RoamPellet[] = [];
  public particles: MotionParticle[] = [];
  private pacDirIndex = 0;
  private pacTurnTimer = 1.6;
  private particleSpawnClock = 0;
  private callbacks: AliveBehaviorCallbacks;

  constructor(callbacks: AliveBehaviorCallbacks = {}) {
    this.callbacks = callbacks;
  }

  public reset(): void {
    this.pellets = [];
    this.particles = [];
    this.pacDirIndex = 0;
    this.pacTurnTimer = 1.4;
  }

  public initForAlive(entities: SketchEntity[], metrics: HeroLayoutMetrics): void {
    this.pellets = [];
    this.particles = [];
    this.pacDirIndex = 2;
    this.pacTurnTimer = 1.2;

    for (let i = 0; i < entities.length; i++) {
      const e = entities[i];
      if (!e.body) continue;
      e.isGrabbed = false;
      e.throwActive = false;
      e.throwVx = 0;
      e.throwVy = 0;
      e.throwAngVel = 0;

      const angle = (i * 2.39996) % (Math.PI * 2);
      const speed = e.animKind === 'jerry' ? 145 : e.animKind === 'tom' ? 120 : 88;
      e.roamVx = Math.cos(angle) * speed;
      e.roamVy = Math.sin(angle) * speed;
      e.roamTimer = 1.0 + (i % 4) * 0.45;
      e.facing = e.roamVx >= 0 ? 1 : -1;
      e.moveAngle = e.animKind === 'pacman' ? CARDINAL_DIRS[this.pacDirIndex].angle : 0;
    }

    const pac = entities.find((e) => e.animKind === 'pacman' && e.body);
    if (pac?.body) {
      this.spawnPelletLine(pac.body.position.x, pac.body.position.y, metrics);
    }
  }

  /**
   * Forgiving top-most character hit picker for effortless grabbing in Alive mode.
   */
  public pickEntityAt(x: number, y: number, entities: SketchEntity[]): SketchEntity | null {
    let best: SketchEntity | null = null;
    let bestDist = Infinity;

    for (let i = entities.length - 1; i >= 0; i--) {
      const e = entities[i];
      if (!e.finalized || !e.body || e.fadingOut) continue;
      const dist = Math.hypot(e.body.position.x - x, e.body.position.y - y);
      const hitRadius = Math.max(e.boundingRadius + 14, 48);
      if (dist <= hitRadius && dist < bestDist) {
        bestDist = dist;
        best = e;
      }
    }
    return best;
  }

  /**
   * Playful cartoon startled hop on a quick tap in Alive mode.
   */
  public pokeEntity(e: SketchEntity, tapX: number, _tapY: number): void {
    if (!e.body) return;
    const pushX = clamp((e.body.position.x - tapX) * 4.5, -240, 240);
    e.throwActive = true;
    e.throwVx = pushX + (Math.random() - 0.5) * 90;
    e.throwVy = -260;
    e.throwAngVel = (pushX >= 0 ? 1 : -1) * 2.2;
    e.squashX = 0.8;
    e.squashY = 1.24;
    this.emitBurst(e.body.position.x, e.body.position.y, '#FACC15', 6);
  }

  public pokeAt(x: number, y: number, entities: SketchEntity[]): boolean {
    const hit = this.pickEntityAt(x, y, entities);
    if (!hit) return false;
    this.pokeEntity(hit, x, y);
    return true;
  }

  public launchEntity(
    e: SketchEntity,
    vx: number,
    vy: number
  ): void {
    e.isGrabbed = false;
    const speed = Math.hypot(vx, vy);
    if (speed > 135) {
      e.throwActive = true;
      e.throwVx = vx;
      e.throwVy = vy;
      e.throwAngVel = clamp(vx * 0.0045, -6.5, 6.5);
      // Crisp launch stretch along flight
      e.squashX = 1.1;
      e.squashY = 0.91;
    } else {
      e.throwActive = false;
      e.roamVx = vx || e.roamVx;
      e.roamVy = vy || e.roamVy;
    }
  }

  public emitBurst(x: number, y: number, color: string, count = 5): void {
    for (let i = 0; i < count; i++) {
      const a = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.5;
      const spd = 45 + Math.random() * 80;
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        life: 0,
        maxLife: 0.34 + Math.random() * 0.2,
        color,
        size: 2.2 + Math.random() * 1.8,
      });
    }
  }

  public update(params: {
    dtSec: number;
    appVersion: AppVersion;
    physicsMode: PhysicsMode;
    entities: SketchEntity[];
    metrics: HeroLayoutMetrics;
  }): void {
    const { dtSec, appVersion, physicsMode, entities, metrics } = params;
    const clampedDt = Math.min(dtSec, 0.05);
    this.particleSpawnClock += clampedDt;

    // 1. Update particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += clampedDt;
      if (p.life >= p.maxLife) {
        this.particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * clampedDt;
      p.y += p.vy * clampedDt;
      p.vx *= Math.exp(-4.5 * clampedDt);
      p.vy *= Math.exp(-4.5 * clampedDt);
    }

    // 2. Always advance subtle idle animation phase & eye tracking in BOTH versions
    const pacman = entities.find((e) => e.animKind === 'pacman' && e.finalized && e.body);
    const ghost = entities.find((e) => e.animKind === 'ghost' && e.finalized && e.body);
    const rick = entities.find((e) => e.animKind === 'rick' && e.finalized && e.body);
    const jerry = entities.find((e) => e.animKind === 'jerry' && e.finalized && e.body);

    for (const e of entities) {
      if (!e.finalized) continue;
      e.animPhase += clampedDt;

      e.blinkCooldown -= clampedDt;
      if (e.blinkCooldown <= 0) {
        if (e.isBlinking) {
          e.isBlinking = false;
          e.blinkCooldown = 2.4 + seededRand(e.animPhase * 13 + e.orbitRadius) * 3.2;
        } else {
          e.isBlinking = true;
          e.blinkCooldown = 0.13;
        }
      }

      const relax = 1 - Math.exp(-10 * clampedDt);
      e.squashX += (1 - e.squashX) * relax;
      e.squashY += (1 - e.squashY) * relax;
    }

    if (ghost?.body && pacman?.body) {
      const dx = pacman.body.position.x - ghost.body.position.x;
      const dy = pacman.body.position.y - ghost.body.position.y;
      const d = Math.hypot(dx, dy) || 1;
      ghost.lookDx = dx / d;
      ghost.lookDy = dy / d;
    }

    // Only run Alive-mode roaming & ballistic throws when appVersion === 'alive' && physicsMode === 'zero'
    if (appVersion !== 'alive' || physicsMode !== 'zero') {
      if (this.pellets.length > 0 && appVersion !== 'alive') {
        this.pellets = [];
      }
      for (const e of entities) {
        e.throwActive = false;
      }
      return;
    }

    const minX = 56;
    const maxX = Math.max(minX + 120, metrics.width - 56);
    const minY = 86;
    const maxY = Math.max(minY + 120, metrics.height - 108);

    const heroBox = metrics.heroRect
      ? {
          left: metrics.heroRect.left - 34,
          right: metrics.heroRect.right + 34,
          top: metrics.heroRect.top - 26,
          bottom: metrics.heroRect.bottom + 24,
        }
      : null;

    for (const pel of this.pellets) {
      if (!pel.eaten && pel.pop < 1) {
        pel.pop = Math.min(1, pel.pop + clampedDt * 5);
      }
    }

    // 3. Step smoothly thrown characters (sub-stepped for silky wall bounces & character bumps!)
    this.stepThrownEntities(entities, clampedDt, minX, maxX, minY, maxY);

    // 4. Step autonomous roaming for all non-grabbed, non-thrown characters
    for (const e of entities) {
      if (!e.finalized || !e.body || e.fadingOut || e.isGrabbed || e.throwActive) continue;
      const body = e.body;
      let px = body.position.x;
      let py = body.position.y;

      if (body.speed > 0.01) {
        Matter.Body.setVelocity(body, { x: 0, y: 0 });
      }
      if (Math.abs(body.angularVelocity) > 0.001) {
        Matter.Body.setAngularVelocity(body, 0);
      }

      if (e.animKind === 'pacman') {
        this.stepPacmanGridRoam(e, clampedDt, minX, maxX, minY, maxY, heroBox, metrics);
        continue;
      }

      if (e.animKind === 'ghost' && pacman?.body) {
        const targetX = pacman.body.position.x - Math.cos(pacman.moveAngle) * 95;
        const targetY =
          pacman.body.position.y -
          Math.sin(pacman.moveAngle) * 95 +
          Math.sin(e.animPhase * 4.2) * 18;
        const dx = targetX - px;
        const dy = targetY - py;
        const d = Math.hypot(dx, dy) || 1;
        const desiredSpeed = d > 18 ? Math.min(125, d * 1.4) : 25;
        e.roamVx += ((dx / d) * desiredSpeed - e.roamVx) * Math.min(1, clampedDt * 4.5);
        e.roamVy += ((dy / d) * desiredSpeed - e.roamVy) * Math.min(1, clampedDt * 4.5);
        Matter.Body.setAngle(body, this.lerpAngle(body.angle, Math.sin(e.animPhase * 4.5) * 0.08, clampedDt * 6));
      } else if (e.animKind === 'tom' && jerry?.body) {
        const dx = jerry.body.position.x - px;
        const dy = jerry.body.position.y - py;
        const d = Math.hypot(dx, dy) || 1;
        const speed = d > 75 ? 128 : 55;
        e.roamVx += ((dx / d) * speed - e.roamVx) * Math.min(1, clampedDt * 3.4);
        e.roamVy += ((dy / d) * speed - e.roamVy) * Math.min(1, clampedDt * 3.4);
        const hop = Math.abs(Math.sin(e.animPhase * 5.2));
        e.squashX = 1 + (0.5 - hop) * 0.1;
        e.squashY = 1 - (0.5 - hop) * 0.12;
        Matter.Body.setAngle(body, this.lerpAngle(body.angle, Math.sin(e.animPhase * 5.2) * 0.11, clampedDt * 6));
      } else if (e.animKind === 'jerry') {
        e.roamTimer -= clampedDt;
        if (e.roamTimer <= 0) {
          e.roamTimer = 0.9 + Math.random() * 1.1;
          const a = Math.atan2(e.roamVy, e.roamVx) + (Math.random() - 0.5) * 2.1;
          e.roamVx = Math.cos(a) * 150;
          e.roamVy = Math.sin(a) * 150;
        }
        const hop = Math.abs(Math.sin(e.animPhase * 8.5));
        e.squashX = 1 - hop * 0.08;
        e.squashY = 1 + hop * 0.1;
        Matter.Body.setAngle(body, this.lerpAngle(body.angle, Math.sin(e.animPhase * 8.5) * 0.12, clampedDt * 7));
        if (this.particleSpawnClock > 0.22 && Math.random() < 0.25) {
          this.particles.push({
            x: px,
            y: py + 18,
            vx: -e.roamVx * 0.18,
            vy: -14,
            life: 0,
            maxLife: 0.32,
            color: 'rgba(24, 24, 27, 0.22)',
            size: 2.2,
          });
        }
      } else if (e.animKind === 'morty' && rick?.body) {
        const targetX = rick.body.position.x + 108;
        const targetY = rick.body.position.y + Math.sin(e.animPhase * 3.5) * 16;
        const dx = targetX - px;
        const dy = targetY - py;
        const d = Math.hypot(dx, dy) || 1;
        const spd = d > 25 ? Math.min(105, d * 1.15) : 15;
        e.roamVx += ((dx / d) * spd - e.roamVx) * Math.min(1, clampedDt * 3.6);
        e.roamVy += ((dy / d) * spd - e.roamVy) * Math.min(1, clampedDt * 3.6);
        Matter.Body.setAngle(body, this.lerpAngle(body.angle, Math.sin(e.animPhase * 11) * 0.065, clampedDt * 8));
      } else if (e.animKind === 'pickle') {
        this.applyGentleWander(e, clampedDt, 112);
        Matter.Body.setAngle(body, body.angle + clampedDt * 2.6);
        const bounce = Math.abs(Math.sin(e.animPhase * 6.2));
        e.squashX = 1 + (0.5 - bounce) * 0.12;
        e.squashY = 1 - (0.5 - bounce) * 0.12;
      } else if (e.animKind === 'mickey') {
        this.applyGentleWander(e, clampedDt, 92);
        const beat = Math.sin(e.animPhase * 6.4);
        e.squashX = 1 + beat * 0.08;
        e.squashY = 1 - beat * 0.09;
        Matter.Body.setAngle(body, this.lerpAngle(body.angle, Math.sin(e.animPhase * 3.2) * 0.14, clampedDt * 6));
      } else if (e.animKind === 'scooby') {
        this.applyGentleWander(e, clampedDt, 108);
        const lope = Math.abs(Math.sin(e.animPhase * 5.8));
        e.squashX = 1 - lope * 0.07;
        e.squashY = 1 + lope * 0.09;
        Matter.Body.setAngle(body, this.lerpAngle(body.angle, Math.sin(e.animPhase * 5.8) * 0.13, clampedDt * 6));
      } else if (e.animKind === 'portal') {
        this.applyGentleWander(e, clampedDt, 46);
        const pulse = Math.sin(e.animPhase * 2.8) * 0.065;
        e.squashX = 1 + pulse;
        e.squashY = 1 - pulse * 0.6;
        Matter.Body.setAngle(body, this.lerpAngle(body.angle, Math.sin(e.animPhase * 1.4) * 0.12, clampedDt * 5));
      } else {
        const spd = e.animKind === 'meeseeks' ? 102 : 76;
        this.applyGentleWander(e, clampedDt, spd);
        const bob = Math.sin(e.animPhase * 4.4);
        e.squashX = 1 + bob * 0.045;
        e.squashY = 1 - bob * 0.045;
        Matter.Body.setAngle(body, this.lerpAngle(body.angle, Math.sin(e.animPhase * 2.6) * 0.09, clampedDt * 6));
      }

      if (heroBox) {
        const insideX = px > heroBox.left && px < heroBox.right;
        const insideY = py > heroBox.top && py < heroBox.bottom;
        if (insideX && insideY) {
          const dLeft = px - heroBox.left;
          const dRight = heroBox.right - px;
          const dTop = py - heroBox.top;
          const dBot = heroBox.bottom - py;
          const m = Math.min(dLeft, dRight, dTop, dBot);
          if (m === dLeft) e.roamVx = -Math.abs(e.roamVx) - 65;
          else if (m === dRight) e.roamVx = Math.abs(e.roamVx) + 65;
          else if (m === dTop) e.roamVy = -Math.abs(e.roamVy) - 65;
          else e.roamVy = Math.abs(e.roamVy) + 65;
        }
      }

      px += e.roamVx * clampedDt;
      py += e.roamVy * clampedDt;

      if (px < minX) {
        px = minX;
        e.roamVx = Math.abs(e.roamVx);
      } else if (px > maxX) {
        px = maxX;
        e.roamVx = -Math.abs(e.roamVx);
      }
      if (py < minY) {
        py = minY;
        e.roamVy = Math.abs(e.roamVy);
      } else if (py > maxY) {
        py = maxY;
        e.roamVy = -Math.abs(e.roamVy);
      }

      e.facing = e.roamVx >= 0 ? 1 : -1;
      Matter.Body.setPosition(body, { x: px, y: py });
    }

    if (this.particleSpawnClock > 0.22) {
      this.particleSpawnClock = 0;
    }
  }

  /**
   * Silky sub-stepped ballistic glide, elastic wall bounces, character-to-character
   * air-hockey bumps, and zero-snap resume into autonomous roaming.
   */
  private stepThrownEntities(
    entities: SketchEntity[],
    dtSec: number,
    minX: number,
    maxX: number,
    minY: number,
    maxY: number
  ): void {
    const substeps = 2;
    const subDt = dtSec / substeps;
    const linDrag = Math.exp(-2.35 * subDt);
    const angDrag = Math.exp(-3.1 * subDt);
    const restitution = 0.74;

    for (let step = 0; step < substeps; step++) {
      for (const e of entities) {
        if (!e.throwActive || e.isGrabbed || !e.body || e.fadingOut) continue;
        const body = e.body;

        let px = body.position.x + e.throwVx * subDt;
        let py = body.position.y + e.throwVy * subDt;
        let bounced = false;
        let impactSpeed = 0;

        if (px < minX) {
          px = minX;
          impactSpeed = Math.abs(e.throwVx);
          e.throwVx = Math.abs(e.throwVx) * restitution;
          e.throwVy *= 0.92;
          e.throwAngVel += clamp(e.throwVy * 0.004, -3, 3);
          e.squashX = 0.8;
          e.squashY = 1.22;
          bounced = true;
        } else if (px > maxX) {
          px = maxX;
          impactSpeed = Math.abs(e.throwVx);
          e.throwVx = -Math.abs(e.throwVx) * restitution;
          e.throwVy *= 0.92;
          e.throwAngVel -= clamp(e.throwVy * 0.004, -3, 3);
          e.squashX = 0.8;
          e.squashY = 1.22;
          bounced = true;
        }

        if (py < minY) {
          py = minY;
          impactSpeed = Math.max(impactSpeed, Math.abs(e.throwVy));
          e.throwVy = Math.abs(e.throwVy) * restitution;
          e.throwVx *= 0.92;
          e.throwAngVel += clamp(e.throwVx * 0.004, -3, 3);
          e.squashX = 1.22;
          e.squashY = 0.8;
          bounced = true;
        } else if (py > maxY) {
          py = maxY;
          impactSpeed = Math.max(impactSpeed, Math.abs(e.throwVy));
          e.throwVy = -Math.abs(e.throwVy) * restitution;
          e.throwVx *= 0.92;
          e.throwAngVel -= clamp(e.throwVx * 0.004, -3, 3);
          e.squashX = 1.22;
          e.squashY = 0.8;
          bounced = true;
        }

        if (bounced && impactSpeed > 150) {
          this.emitBurst(px, py, 'rgba(24, 24, 27, 0.28)', 5);
          this.callbacks.onBounceImpact?.(clamp(impactSpeed / 950, 0.15, 1));
        }

        // Smooth air drag & angular coast
        e.throwVx *= linDrag;
        e.throwVy *= linDrag;
        e.throwAngVel *= angDrag;

        Matter.Body.setPosition(body, { x: px, y: py });
        Matter.Body.setAngle(body, body.angle + e.throwAngVel * subDt);

        if (e.animKind === 'pacman') {
          e.moveAngle = Math.atan2(e.throwVy, e.throwVx);
        }

        // Smooth elastic character-to-character bowling bumps!
        for (const other of entities) {
          if (
            other === e ||
            !other.finalized ||
            !other.body ||
            other.isGrabbed ||
            other.fadingOut
          ) {
            continue;
          }
          const ox = other.body.position.x;
          const oy = other.body.position.y;
          const dx = ox - px;
          const dy = oy - py;
          const dist = Math.hypot(dx, dy);
          const minDist = Math.min((e.boundingRadius + other.boundingRadius) * 0.7, 84);

          if (dist > 0.5 && dist < minDist) {
            const nx = dx / dist;
            const ny = dy / dist;
            const otherVx = other.throwActive ? other.throwVx : other.roamVx;
            const otherVy = other.throwActive ? other.throwVy : other.roamVy;
            const relVn = (otherVx - e.throwVx) * nx + (otherVy - e.throwVy) * ny;

            if (relVn < 0) {
              // Gentle separation so shapes never overlap or jitter
              const sep = (minDist - dist) * 0.52;
              Matter.Body.setPosition(body, { x: px - nx * sep, y: py - ny * sep });
              Matter.Body.setPosition(other.body, { x: ox + nx * sep, y: oy + ny * sep });

              const j = -(1 + 0.76) * relVn * 0.5;
              e.throwVx -= j * nx;
              e.throwVy -= j * ny;

              const nextOtherVx = otherVx + j * nx;
              const nextOtherVy = otherVy + j * ny;
              if (Math.hypot(nextOtherVx, nextOtherVy) > 155) {
                other.throwActive = true;
                other.throwVx = nextOtherVx;
                other.throwVy = nextOtherVy;
                other.throwAngVel = clamp(j * 0.006, -4.5, 4.5);
              } else {
                other.roamVx = nextOtherVx;
                other.roamVy = nextOtherVy;
              }

              e.squashX = 0.86;
              e.squashY = 1.15;
              other.squashX = 1.16;
              other.squashY = 0.86;
              this.emitBurst((px + ox) * 0.5, (py + oy) * 0.5, '#FACC15', 4);
              this.callbacks.onBounceImpact?.(clamp(Math.abs(relVn) / 900, 0.14, 0.9));
            }
          }
        }

        // Seamless zero-snap handoff back into autonomous roaming once momentum settles
        const speed = Math.hypot(e.throwVx, e.throwVy);
        if (speed < 145) {
          e.throwActive = false;
          e.roamVx = e.throwVx;
          e.roamVy = e.throwVy;
          e.throwAngVel = 0;
        }
      }
    }
  }

  private lerpAngle(current: number, target: number, alpha: number): number {
    const diff = Math.atan2(Math.sin(target - current), Math.cos(target - current));
    return current + diff * Math.min(1, alpha);
  }

  private applyGentleWander(e: SketchEntity, dtSec: number, targetSpeed: number): void {
    e.roamTimer -= dtSec;
    if (e.roamTimer <= 0) {
      e.roamTimer = 1.4 + Math.random() * 1.8;
      const curAngle = Math.atan2(e.roamVy, e.roamVx);
      const nextAngle = curAngle + (Math.random() - 0.5) * 1.4;
      e.roamVx = Math.cos(nextAngle) * targetSpeed;
      e.roamVy = Math.sin(nextAngle) * targetSpeed;
    }
    const curSpd = Math.hypot(e.roamVx, e.roamVy) || 1;
    if (curSpd > targetSpeed * 1.3 || curSpd < targetSpeed * 0.6) {
      const blend = 1 - Math.exp(-3 * dtSec);
      const s = curSpd + (targetSpeed - curSpd) * blend;
      e.roamVx = (e.roamVx / curSpd) * s;
      e.roamVy = (e.roamVy / curSpd) * s;
    }
  }

  private stepPacmanGridRoam(
    pac: SketchEntity,
    dtSec: number,
    minX: number,
    maxX: number,
    minY: number,
    maxY: number,
    heroBox: { left: number; right: number; top: number; bottom: number } | null,
    metrics: HeroLayoutMetrics
  ): void {
    const body = pac.body!;
    const speed = 132;
    this.pacTurnTimer -= dtSec;

    let dir = CARDINAL_DIRS[this.pacDirIndex];
    let nx = body.position.x + dir.dx * speed * dtSec;
    let ny = body.position.y + dir.dy * speed * dtSec;

    const hitsEdge = nx < minX || nx > maxX || ny < minY || ny > maxY;
    const hitsHero =
      heroBox !== null &&
      nx > heroBox.left &&
      nx < heroBox.right &&
      ny > heroBox.top &&
      ny < heroBox.bottom;

    if (hitsEdge || hitsHero || this.pacTurnTimer <= 0) {
      const candidates = [
        (this.pacDirIndex + 1) % 4,
        (this.pacDirIndex + 3) % 4,
        (this.pacDirIndex + 2) % 4,
      ];
      for (const idx of candidates) {
        const c = CARDINAL_DIRS[idx];
        const tx = body.position.x + c.dx * 70;
        const ty = body.position.y + c.dy * 70;
        const okEdge = tx >= minX && tx <= maxX && ty >= minY && ty <= maxY;
        const okHero =
          !heroBox ||
          tx <= heroBox.left ||
          tx >= heroBox.right ||
          ty <= heroBox.top ||
          ty >= heroBox.bottom;
        if (okEdge && okHero) {
          this.pacDirIndex = idx;
          break;
        }
      }
      this.pacTurnTimer = 1.5 + Math.random() * 1.4;
      dir = CARDINAL_DIRS[this.pacDirIndex];
      nx = clamp(body.position.x + dir.dx * speed * dtSec, minX, maxX);
      ny = clamp(body.position.y + dir.dy * speed * dtSec, minY, maxY);
      this.spawnPelletLine(nx, ny, metrics);
    }

    pac.roamVx = dir.dx * speed;
    pac.roamVy = dir.dy * speed;
    pac.moveAngle = dir.angle;
    Matter.Body.setPosition(body, { x: nx, y: ny });
    Matter.Body.setAngle(body, this.lerpAngle(body.angle, 0, dtSec * 8));

    let remaining = 0;
    for (const pel of this.pellets) {
      if (pel.eaten) continue;
      if (Math.hypot(nx - pel.x, ny - pel.y) < 30) {
        pel.eaten = true;
        this.emitBurst(pel.x, pel.y, '#FACC15', 4);
      } else {
        remaining++;
      }
    }
    if (remaining === 0) {
      this.spawnPelletLine(nx, ny, metrics);
    }
  }

  private spawnPelletLine(x: number, y: number, metrics: HeroLayoutMetrics): void {
    const dir = CARDINAL_DIRS[this.pacDirIndex];
    const step = GRID_THEME.gridSizePx * 1.15;
    const nextPellets: RoamPellet[] = [];
    for (let i = 1; i <= 4; i++) {
      const px = x + dir.dx * step * i;
      const py = y + dir.dy * step * i;
      if (px > 56 && px < metrics.width - 56 && py > 88 && py < metrics.height - 106) {
        nextPellets.push({ x: px, y: py, eaten: false, pop: 0 });
      }
    }
    this.pellets = nextPellets;
  }
}
