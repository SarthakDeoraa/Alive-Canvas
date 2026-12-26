import { describe, expect, it } from 'vitest';
import { AliveBehavior, computeWeightedThrowVelocity } from '../src/engine/AliveBehavior';
import {
  computeCursorOrbitalForce,
  CURSOR_FIELD_CONFIG,
  PhysicsWorld,
} from '../src/engine/PhysicsWorld';
import {
  preparePhysicsPolyline,
  simplifyRDP,
  slicePointsByArcProgress,
} from '../src/engine/StrokeGeometry';
import type { DoodleAnimKind, RawPoint, SketchEntity } from '../src/types/sketch';

function makeEntity(
  world: PhysicsWorld,
  id: string,
  points: RawPoint[],
  animKind?: DoodleAnimKind
): SketchEntity {
  const built = world.createStrokeBody([{ points, size: 3.2 }], id);
  expect(built).not.toBeNull();
  const entity: SketchEntity = {
    id,
    source: 'user',
    animKind,
    pieces: [
      {
        color: '#18181B',
        closed: false,
        detailOnly: false,
        size: 3.2,
        thinning: 0.34,
        taperStart: 5,
        taperEnd: 7,
        worldPoints: points,
        localPath: null,
        localFillPath: null,
        centerOffsetX: built!.body.position.x,
        centerOffsetY: built!.body.position.y,
      },
    ],
    body: built!.body,
    introStartMs: 0,
    introDurationMs: 0,
    progress: 1,
    finalized: true,
    lift: 0,
    opacity: 1,
    fadingOut: false,
    orbitRadius: 150,
    orbitDirection: 1,
    boundingRadius: built!.boundingRadius,
    ignoredObstacleIds: new Set(),
    animPhase: 0,
    facing: 1,
    moveAngle: 0,
    squashX: 1,
    squashY: 1,
    roamVx: 0,
    roamVy: 0,
    roamTimer: 1,
    blinkCooldown: 2,
    isBlinking: false,
    lookDx: -1,
    lookDy: 0,
    isGrabbed: false,
    throwActive: false,
    throwVx: 0,
    throwVy: 0,
    throwAngVel: 0,
  };
  world.addEntityBody(entity);
  return entity;
}

describe('StrokeGeometry', () => {
  it('simplifies noisy polylines while preserving endpoints and bounding segment budget', () => {
    const spiral: RawPoint[] = [];
    for (let i = 0; i <= 120; i++) {
      const t = (i / 120) * Math.PI * 6;
      spiral.push({ x: 300 + Math.cos(t) * (15 + t * 4), y: 300 + Math.sin(t) * (15 + t * 4) });
    }
    const simplified = simplifyRDP(spiral, 5);
    expect(simplified[0]).toEqual(spiral[0]);
    expect(simplified[simplified.length - 1]).toEqual(spiral[spiral.length - 1]);

    const physicsPoly = preparePhysicsPolyline(spiral, 5, 16);
    expect(physicsPoly.length).toBeLessThanOrEqual(17);
    expect(physicsPoly.length).toBeGreaterThanOrEqual(2);
  });

  it('slices stroke arcs smoothly at intermediate progress values', () => {
    const line: RawPoint[] = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
    ];
    const mid = slicePointsByArcProgress(line, 0.5);
    expect(mid.tip).not.toBeNull();
    expect(mid.tip!.x).toBeCloseTo(50, 2);
    expect(mid.tip!.y).toBeCloseTo(0, 2);
  });
});

describe('PhysicsWorld & AliveBehavior', () => {
  it('builds stable convex capsule compound bodies even for self-intersecting loops and single dots', () => {
    const world = new PhysicsWorld();

    const figure8: RawPoint[] = [];
    for (let i = 0; i <= 64; i++) {
      const t = (i / 64) * Math.PI * 2;
      figure8.push({ x: 400 + Math.sin(t) * 60, y: 300 + Math.sin(t * 2) * 35 });
    }
    const loopResult = world.createStrokeBody([{ points: figure8, size: 3.2 }], 'fig8');
    expect(loopResult).not.toBeNull();
    expect(Number.isFinite(loopResult!.body.position.x)).toBe(true);
    expect(Number.isFinite(loopResult!.body.position.y)).toBe(true);
    expect(loopResult!.body.parts.length).toBeGreaterThan(2);

    const dotResult = world.createStrokeBody([{ points: [{ x: 200, y: 200 }], size: 3.2 }], 'dot');
    expect(dotResult).not.toBeNull();
    expect(Number.isFinite(dotResult!.body.position.x)).toBe(true);
  });

  it('cuts gravity & cursor attractor synchronously on setModeImmediate("zero") and smoothly decelerates motion', () => {
    const world = new PhysicsWorld();
    world.syncBoundsAndObstacles(1440, 900, [], []);

    const entity = makeEntity(world, 'stroke-1', [
      { x: 400, y: 200 },
      { x: 480, y: 210 },
      { x: 540, y: 205 },
    ]);

    world.setModeImmediate('gravity', [entity]);
    expect(world.getGravity().y).toBeGreaterThan(0);

    for (let i = 0; i < 25; i++) {
      world.step(16.67, [entity]);
    }
    const speedBeforeExit = entity.body!.speed;
    expect(speedBeforeExit).toBeGreaterThan(1.5);

    world.setModeImmediate('zero', [entity]);
    expect(world.getMode()).toBe('zero');
    expect(world.getGravity()).toEqual({ x: 0, y: 0 });
    expect(world.isAttractorActive()).toBe(false);

    world.step(16.67, [entity]);
    const speedAfterOneFrame = entity.body!.speed;
    expect(speedAfterOneFrame).toBeGreaterThan(0.5);
    expect(speedAfterOneFrame).toBeLessThan(speedBeforeExit);

    for (let i = 0; i < 70; i++) {
      world.step(16.67, [entity]);
    }
    expect(entity.body!.speed).toBeLessThan(0.05);
  });

  it('Cursor Gravity orbital field repels inside exclusion core and attracts + swirls outside preferred shell', () => {
    const inner = computeCursorOrbitalForce({
      bodyX: 475,
      bodyY: 400,
      bodyVx: 0,
      bodyVy: 0,
      bodyMass: 1,
      cursorX: 500,
      cursorY: 400,
      preferredOrbitRadius: 150,
      orbitDirection: 1,
    });
    expect(inner.fx).toBeLessThan(0);

    const outer = computeCursorOrbitalForce({
      bodyX: 180,
      bodyY: 400,
      bodyVx: 0,
      bodyVy: 0,
      bodyMass: 1,
      cursorX: 500,
      cursorY: 400,
      preferredOrbitRadius: 150,
      orbitDirection: 1,
    });
    expect(outer.fx).toBeGreaterThan(0);
    expect(Math.abs(outer.fy)).toBeGreaterThan(0);
    expect(CURSOR_FIELD_CONFIG.coreRadius).toBeLessThan(CURSOR_FIELD_CONFIG.minOrbitRadius);
  });

  it('computes smooth clamped throw velocity and damps to zero after a pause', () => {
    const fastSamples = [
      { x: 100, y: 200, tMs: 1000 },
      { x: 130, y: 195, tMs: 1016 },
      { x: 170, y: 190, tMs: 1032 },
      { x: 220, y: 180, tMs: 1048 },
    ];
    const v = computeWeightedThrowVelocity(fastSamples, 1052, 1650);
    expect(v.vx).toBeGreaterThan(1000);
    expect(Math.hypot(v.vx, v.vy)).toBeLessThanOrEqual(1650.1);

    // Paused > 110ms before release -> smooth drop with 0 launch velocity
    const paused = computeWeightedThrowVelocity(fastSamples, 1200, 1650);
    expect(paused).toEqual({ vx: 0, vy: 0 });
  });

  it('AliveBehavior smoothly coasts thrown characters, bounces off walls, and hands off seamlessly back to roaming', () => {
    const world = new PhysicsWorld();
    const metrics = { width: 1440, height: 900, heroRect: null, obstacles: [] };
    world.syncBoundsAndObstacles(1440, 900, [], []);

    const mickey = makeEntity(
      world,
      'intro-mickey',
      [
        { x: 1300, y: 300 },
        { x: 1340, y: 300 },
        { x: 1340, y: 340 },
      ],
      'mickey'
    );

    const alive = new AliveBehavior();
    alive.initForAlive([mickey], metrics);

    // Launch briskly right toward right wall
    alive.launchEntity(mickey, 900, 120);
    expect(mickey.throwActive).toBe(true);

    // Step ~250ms: should hit right wall and rebound leftward (throwVx < 0)
    for (let i = 0; i < 16; i++) {
      alive.update({
        dtSec: 0.0167,
        appVersion: 'alive',
        physicsMode: 'zero',
        entities: [mickey],
        metrics,
      });
    }
    expect(mickey.throwVx).toBeLessThan(0);
    expect(mickey.body!.position.x).toBeLessThanOrEqual(1440 - 55);

    // Step ~1.5s more: smoothly decelerates and hands back to autonomous roaming (throwActive === false)
    for (let i = 0; i < 100; i++) {
      alive.update({
        dtSec: 0.0167,
        appVersion: 'alive',
        physicsMode: 'zero',
        entities: [mickey],
        metrics,
      });
    }
    expect(mickey.throwActive).toBe(false);
    expect(Number.isFinite(mickey.body!.position.x)).toBe(true);
  });
});
