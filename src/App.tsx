import { useCallback, useEffect, useRef, useState } from 'react';
import { HeroContent } from './components/HeroContent';
import { PhysicsDock } from './components/PhysicsDock';
import { TopHeader } from './components/TopHeader';
import { INK_OPTIONS } from './constants/palette';
import { SketchController } from './engine/SketchController';
import type {
  AppVersion,
  HeroLayoutMetrics,
  InkId,
  PhysicsMode,
  StaticObstacleRect,
} from './types/sketch';

function toPlainRect(rect: DOMRect) {
  return {
    left: rect.left,
    top: rect.top,
    right: rect.right,
    bottom: rect.bottom,
    width: rect.width,
    height: rect.height,
  };
}

export function App() {
  const gridCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const inkCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const heroRef = useRef<HTMLDivElement | null>(null);
  const dockRef = useRef<HTMLDivElement | null>(null);

  const controllerRef = useRef<SketchController | null>(null);

  const [appVersion, setAppVersion] = useState<AppVersion>('canvas');
  const [mode, setMode] = useState<PhysicsMode>('zero');
  const [activeInkId, setActiveInkId] = useState<InkId>('jet');
  const [totalCount, setTotalCount] = useState<number>(0);
  const [muted, setMuted] = useState<boolean>(false);

  const measureMetrics = useCallback((): HeroLayoutMetrics => {
    const width = window.innerWidth;
    const height = window.innerHeight;

    const heroEl = heroRef.current;
    const obstacles: StaticObstacleRect[] = [];

    if (dockRef.current) {
      const r = dockRef.current.getBoundingClientRect();
      if (r.width > 8 && r.height > 8) {
        obstacles.push({
          id: 'physics-dock',
          x: r.left,
          y: r.top,
          width: r.width,
          height: r.height,
          radius: 26,
        });
      }
    }

    return {
      width,
      height,
      heroRect: heroEl ? toPlainRect(heroEl.getBoundingClientRect()) : null,
      obstacles,
    };
  }, []);

  useEffect(() => {
    const gridCanvas = gridCanvasRef.current;
    const inkCanvas = inkCanvasRef.current;
    if (!gridCanvas || !inkCanvas) return;

    const controller = new SketchController({
      gridCanvas,
      inkCanvas,
      measureMetrics,
      callbacks: {
        onModeChange: (nextMode) => setMode(nextMode),
        onVersionChange: (nextVersion) => setAppVersion(nextVersion),
        onCountsChange: ({ totalCount: nextTotal }) => setTotalCount(nextTotal),
        onMuteChange: (nextMuted) => setMuted(nextMuted),
      },
    });
    controllerRef.current = controller;

    let cancelled = false;
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => {
        if (!cancelled) {
          controller.handleResize();
        }
      });
    }

    return () => {
      cancelled = true;
      controller.dispose();
      controllerRef.current = null;
    };
  }, [measureMetrics]);

  const handleVersionChange = useCallback((nextVersion: AppVersion) => {
    controllerRef.current?.setAppVersion(nextVersion);
  }, []);

  const handleModeChange = useCallback((nextMode: PhysicsMode) => {
    controllerRef.current?.setMode(nextMode);
  }, []);

  const handleInkChange = useCallback((inkId: InkId) => {
    setActiveInkId(inkId);
    const found = INK_OPTIONS.find((i) => i.id === inkId);
    if (found) {
      controllerRef.current?.setInkColor(found.hex);
    }
  }, []);

  const handleToggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      controllerRef.current?.setMuted(next);
      return next;
    });
  }, []);

  const handleUndo = useCallback(() => {
    controllerRef.current?.undoLastStroke();
  }, []);

  const handleReplay = useCallback(() => {
    controllerRef.current?.replayIntro();
  }, []);

  const handleClear = useCallback(() => {
    controllerRef.current?.clearAll();
  }, []);

  return (
    <main className="relative h-[100dvh] w-screen overflow-hidden select-none">
      {/* Layer 0: Clean Uniform Vertical & Horizontal Boxy Grid */}
      <canvas
        ref={gridCanvasRef}
        aria-hidden="true"
        className="fixed inset-0 z-0 pointer-events-none"
      />

      {/* Layer 1: Dynamic 60-120fps Fine-Liner Ink, Animated Cast & Physics Canvas */}
      <canvas
        ref={inkCanvasRef}
        data-testid="sketch-canvas"
        aria-label="Interactive drafting canvas"
        className={`fixed inset-0 z-20 touch-none ${
          appVersion === 'canvas' ? 'cursor-none' : 'cursor-default'
        }`}
      />

      {/* Floating Dummy Navbar + Canvas/Alive Version Switcher + Mute */}
      <TopHeader
        appVersion={appVersion}
        muted={muted}
        onVersionChange={handleVersionChange}
        onToggleMute={handleToggleMute}
      />

      {/* Centered Hand-Inked Stacked Wordmark (z-10, pointer-events-none) */}
      <HeroContent heroRef={heroRef} />

      {/* Floating Bottom Control Dock (z-30) */}
      <PhysicsDock
        dockRef={dockRef}
        appVersion={appVersion}
        mode={mode}
        activeInkId={activeInkId}
        totalCount={totalCount}
        onModeChange={handleModeChange}
        onInkChange={handleInkChange}
        onUndo={handleUndo}
        onReplay={handleReplay}
        onClear={handleClear}
      />
    </main>
  );
}

export default App;
