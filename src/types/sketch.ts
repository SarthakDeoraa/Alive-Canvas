import type Matter from 'matter-js';

export type PhysicsMode = 'zero' | 'gravity' | 'cursor';

export type AppVersion = 'canvas' | 'alive';

export type InkId = 'jet' | 'portal' | 'pink' | 'cyan' | 'gold' | 'violet';

export type DoodleAnimKind =
  | 'pacman'
  | 'ghost'
  | 'portal'
  | 'rick'
  | 'morty'
  | 'pickle'
  | 'meeseeks'
  | 'tom'
  | 'jerry'
  | 'mickey'
  | 'scooby'
  | 'phineas-ferb';

export interface InkOption {
  id: InkId;
  name: string;
  hex: string;
  ringHex: string;
  shortcut: string;
}

export interface RawPoint {
  x: number;
  y: number;
  pressure?: number;
}

export interface AuthoredStrokePiece {
  points: RawPoint[];
  color: string;
  size: number;
  thinning?: number;
  taperStart?: number;
  taperEnd?: number;
  fillColor?: string;
  closed?: boolean;
  detailOnly?: boolean;
  /** Optional role tag for live procedural sub-animations (e.g. rotating portal spiral) */
  partRole?: 'portal-spiral';
}

export interface IntroDoodleSpec {
  id: string;
  animKind: DoodleAnimKind;
  startDelay: number; // ms
  duration: number; // ms
  pieces: AuthoredStrokePiece[];
  /** Base visual radius used for dynamic procedural characters like Pac-Man / Ghost */
  proceduralRadius?: number;
  /** Initial spawn center for procedural characters */
  spawnX?: number;
  spawnY?: number;
}

export interface FinalizedPiece {
  color: string;
  fillColor?: string;
  closed: boolean;
  detailOnly: boolean;
  partRole?: 'portal-spiral';
  size: number;
  thinning: number;
  taperStart: number;
  taperEnd: number;
  worldPoints: RawPoint[];
  localPath: Path2D | null;
  localFillPath: Path2D | null;
  centerOffsetX: number;
  centerOffsetY: number;
}

export interface SketchEntity {
  id: string;
  source: 'intro' | 'user';
  animKind?: DoodleAnimKind;
  proceduralRadius?: number;
  pieces: FinalizedPiece[];
  body: Matter.Body | null;
  introStartMs: number;
  introDurationMs: number;
  progress: number; // 0..1
  finalized: boolean;
  lift: number;
  opacity: number;
  fadingOut: boolean;
  orbitRadius: number;
  orbitDirection: 1 | -1;
  boundingRadius: number;
  ignoredObstacleIds: Set<string>;
  /** Live animation & Alive-mode roaming state */
  animPhase: number;
  facing: 1 | -1;
  moveAngle: number;
  squashX: number;
  squashY: number;
  roamVx: number;
  roamVy: number;
  roamTimer: number;
  blinkCooldown: number;
  isBlinking: boolean;
  lookDx: number;
  lookDy: number;
  /** Smooth drag & throw state in Alive mode */
  isGrabbed: boolean;
  throwActive: boolean;
  throwVx: number;
  throwVy: number;
  throwAngVel: number;
}

export interface RoamPellet {
  x: number;
  y: number;
  eaten: boolean;
  pop: number; // 0..1 pop-in scale
}

export interface MotionParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
}

export interface StaticObstacleRect {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  radius: number;
}

export interface HeroLayoutMetrics {
  width: number;
  height: number;
  heroRect: { left: number; top: number; right: number; bottom: number; width: number; height: number } | null;
  obstacles: StaticObstacleRect[];
}

export interface DebugSnapshot {
  appVersion: AppVersion;
  canDraw: boolean;
  grabbedId: string | null;
  mode: PhysicsMode;
  gravity: { x: number; y: number };
  attractorActive: boolean;
  cursor: { x: number; y: number; inside: boolean };
  strokeCount: number;
  userStrokeCount: number;
  introCount: number;
  fps: number;
  bodies: Array<{
    id: string;
    source: 'intro' | 'user';
    animKind?: DoodleAnimKind;
    x: number;
    y: number;
    vx: number;
    vy: number;
    angle: number;
    speed: number;
    finalized: boolean;
  }>;
}

declare global {
  interface Window {
    __SKETCH_DEBUG__?: {
      getSnapshot: () => DebugSnapshot;
      setMode: (mode: PhysicsMode) => void;
      setAppVersion: (version: AppVersion) => void;
    };
  }
}
