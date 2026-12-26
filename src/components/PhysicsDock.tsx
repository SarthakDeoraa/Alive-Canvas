import type { RefObject } from 'react';
import { motion } from 'motion/react';
import { RotateCcw, Trash2, Undo2 } from 'lucide-react';
import { INK_OPTIONS } from '../constants/palette';
import type { AppVersion, InkId, PhysicsMode } from '../types/sketch';

interface PhysicsDockProps {
  dockRef: RefObject<HTMLDivElement | null>;
  appVersion: AppVersion;
  mode: PhysicsMode;
  activeInkId: InkId;
  totalCount: number;
  onModeChange: (mode: PhysicsMode) => void;
  onInkChange: (inkId: InkId) => void;
  onUndo: () => void;
  onReplay: () => void;
  onClear: () => void;
}

const MODES: Array<{
  id: PhysicsMode;
  label: string;
  shortcut: string;
}> = [
  { id: 'zero', label: 'No Gravity', shortcut: '1' },
  { id: 'gravity', label: 'Gravity', shortcut: '2' },
  { id: 'cursor', label: 'Cursor', shortcut: '3' },
];

function ModeIcon({ id, active }: { id: PhysicsMode; active: boolean }) {
  if (id === 'zero') {
    return (
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <circle cx="8" cy="8" r="2.3" stroke="currentColor" strokeWidth="1.4" />
        <path
          d="M2.2 8H4.2M11.8 8H13.8"
          stroke="currentColor"
          strokeWidth="1.35"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  if (id === 'gravity') {
    return (
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path
          d="M8 2.5V10.5M8 10.5L5.2 7.7M8 10.5L10.8 7.7"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M3.2 13.5H12.8"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle
        cx="8"
        cy="8"
        r="5.2"
        stroke="currentColor"
        strokeWidth="1.25"
        strokeDasharray="2.4 2.2"
      />
      <circle
        cx="8"
        cy="8"
        r="2"
        fill={active ? '#4ADE80' : 'currentColor'}
      />
    </svg>
  );
}

export function PhysicsDock({
  dockRef,
  appVersion,
  mode,
  activeInkId,
  totalCount,
  onModeChange,
  onInkChange,
  onUndo,
  onReplay,
  onClear,
}: PhysicsDockProps) {
  const isCanvas = appVersion === 'canvas';

  return (
    <div className="fixed bottom-5 sm:bottom-6 left-1/2 -translate-x-1/2 z-30 flex flex-col items-center pointer-events-none select-none max-w-[calc(100vw-24px)]">
      <motion.div
        ref={dockRef}
        layout
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
        data-interactive-ui="true"
        data-testid="physics-dock"
        className="sketch-dock flex items-center gap-1.5 rounded-full p-1.5 pointer-events-auto"
      >
        {/* 3-Mode Physics Segmented Control */}
        <div
          role="group"
          aria-label="Physics Mode"
          className="relative flex items-center rounded-full bg-[#18181B]/[0.05] p-0.5"
        >
          {MODES.map((m) => {
            const active = mode === m.id;
            const darkPill = active && m.id !== 'zero';
            return (
              <button
                key={m.id}
                type="button"
                data-physics-mode={m.id}
                data-active={active ? 'true' : 'false'}
                aria-pressed={active}
                title={`${m.label} (${m.shortcut})`}
                onClick={() => onModeChange(m.id)}
                className={`relative z-10 flex items-center gap-1.5 rounded-full px-3 sm:px-3.5 py-1.5 text-[12.5px] sm:text-[13px] font-medium tracking-[-0.01em] transition-colors duration-150 cursor-pointer whitespace-nowrap ${
                  darkPill
                    ? 'text-white'
                    : active
                      ? 'text-[#18181B]'
                      : 'text-[#52525B] hover:text-[#18181B]'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="physics-mode-thumb"
                    transition={{ type: 'spring', stiffness: 520, damping: 36, mass: 0.78 }}
                    className={`absolute inset-0 -z-10 rounded-full ${
                      m.id === 'zero'
                        ? 'bg-white shadow-[0_1px_3px_rgba(24,24,27,0.08),0_4px_10px_-3px_rgba(24,24,27,0.06)] border border-[#18181B]/[0.07]'
                        : 'bg-[#18181B] shadow-[0_3px_12px_-3px_rgba(24,24,27,0.42)]'
                    }`}
                  />
                )}
                <ModeIcon id={m.id} active={active} />
                <span>{m.label}</span>
              </button>
            );
          })}
        </div>

        {/* Drawing Ink Palette — shown ONLY in Canvas mode (hidden when drawing is disabled in Alive mode) */}
        {isCanvas && (
          <>
            <div className="h-5 w-px bg-[#18181B]/10 mx-0.5 shrink-0" aria-hidden="true" />

            <div
              role="group"
              aria-label="Ink Color"
              data-testid="ink-palette"
              className="flex items-center gap-0.5 px-0.5"
            >
              {INK_OPTIONS.map((ink) => {
                const active = activeInkId === ink.id;
                return (
                  <button
                    key={ink.id}
                    type="button"
                    data-ink-id={ink.id}
                    aria-label={`Select ${ink.name} ink`}
                    aria-pressed={active}
                    title={ink.name}
                    onClick={() => onInkChange(ink.id)}
                    className="relative flex h-7 w-7 items-center justify-center rounded-full transition-transform duration-150 hover:scale-110 active:scale-95 cursor-pointer"
                  >
                    {active && (
                      <motion.span
                        layoutId="ink-active-ring"
                        transition={{ type: 'spring', stiffness: 560, damping: 36 }}
                        className="absolute inset-0.5 rounded-full border-[1.5px]"
                        style={{ borderColor: ink.hex }}
                      />
                    )}
                    <span
                      className="h-3.5 w-3.5 rounded-full shadow-[inset_0_1px_1px_rgba(255,255,255,0.3)]"
                      style={{ backgroundColor: ink.hex }}
                    />
                  </button>
                );
              })}
            </div>
          </>
        )}

        <div className="h-5 w-px bg-[#18181B]/10 mx-0.5 shrink-0 hidden sm:block" aria-hidden="true" />

        {/* Utility Controls */}
        <div className="hidden sm:flex items-center gap-0.5 pr-0.5">
          {isCanvas && (
            <button
              type="button"
              onClick={onUndo}
              disabled={totalCount === 0}
              aria-label="Undo last stroke"
              title="Undo (⌘Z)"
              className="flex h-8 w-8 items-center justify-center rounded-full text-[#52525B] transition-colors duration-150 hover:bg-[#18181B]/[0.06] hover:text-[#18181B] disabled:opacity-30 disabled:pointer-events-none cursor-pointer"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={onReplay}
            aria-label="Replay intro doodles"
            title="Replay doodles (R)"
            className="flex h-8 w-8 items-center justify-center rounded-full text-[#52525B] transition-colors duration-150 hover:bg-[#18181B]/[0.06] hover:text-[#18181B] cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>

          {isCanvas && (
            <button
              type="button"
              onClick={onClear}
              disabled={totalCount === 0}
              aria-label="Clear canvas"
              title="Clear sheet (C)"
              className="flex h-8 w-8 items-center justify-center rounded-full text-[#52525B] transition-colors duration-150 hover:bg-[#18181B]/[0.06] hover:text-[#EC4899] disabled:opacity-30 disabled:pointer-events-none cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </motion.div>
    </div>
  );
}
