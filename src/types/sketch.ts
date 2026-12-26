import type Matter from 'matter-js';

export type PhysicsMode = 'zero' | 'gravity' | 'cursor';

export type InkId = 'jet' | 'portal' | 'pink' | 'cyan' | 'gold' | 'violet';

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
  /** Optional subtle flat fill inside a closed doodle contour (e.g., white eyes, Pac-Man gold, BMO teal) */
  fillColor?: string;
  closed?: boolean;
  /** Whether to skip physics capsule generation for tiny inner facial details */
  detailOnly?: boolean;
}

export interface IntroDoodleSpec {
  id: string;
  startDelay: number; // ms
  duration: number; // ms
  pieces: AuthoredStrokePiece[];
}

export interface FinalizedPiece {
  color: string;
  fillColor?: string;
  closed: boolean;
  detailOnly: boolean;
  size: number;
  thinning: number;
  taperStart: number;
  taperEnd: number;
  /** World points used during progressive intro draw */
  worldPoints: RawPoint[];
  /** Stroke Path2D in local center-of-mass space once physics body is built */
  localPath: Path2D | null;
  /** Optional inner fill Path2D in local center-of-mass space */
  localFillPath: Path2D | null;
  centerOffsetX: number;
  centerOffsetY: number;
}

export interface SketchEntity {
  id: string;
  source: 'intro' | 'user';
  pieces: FinalizedPiece[];
  body: Matter.Body | null;
  /** Intro progressive animation state */
  introStartMs: number;
  introDurationMs: number;
  progress: number; // 0..1
  finalized: boolean;
  /** Visual physical lift 0 (flat ink) -> 1 (lifted cutout) */
  lift: number;
  /** Fade opacity for graceful stroke cap / undo */
  opacity: number;
  fadingOut: boolean;
  /** Per-body orbital characteristics for Cursor Gravity */
  orbitRadius: number;
  orbitDirection: 1 | -1;
  boundingRadius: number;
  ignoredObstacleIds: Set<string>;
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
    };
  }
}
