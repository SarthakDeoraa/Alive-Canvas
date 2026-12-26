import { useState } from 'react';
import { motion } from 'motion/react';
import { PenTool, Sparkles, Volume2, VolumeX } from 'lucide-react';
import type { AppVersion } from '../types/sketch';

interface TopHeaderProps {
  appVersion: AppVersion;
  muted: boolean;
  onVersionChange: (version: AppVersion) => void;
  onToggleMute: () => void;
}

const NAV_ITEMS = ['Work', 'Play', 'Journal', 'About'] as const;

/**
 * Matching indie-zine floating dummy navbar:
 * - Left: Compact bold FREEHAND hand-inked mark
 * - Center: Clean frosted pill with dummy links (Work, Play, Journal, About)
 * - Right: Prominent spring-animated [Canvas | Alive] 2-version toggle + mute control
 * Every interactive element carries data-interactive-ui="true" and never triggers viewport exit.
 */
export function TopHeader({
  appVersion,
  muted,
  onVersionChange,
  onToggleMute,
}: TopHeaderProps) {
  const [activeNav, setActiveNav] = useState<(typeof NAV_ITEMS)[number]>('Play');

  return (
    <header className="fixed inset-x-0 top-0 z-30 grid grid-cols-[1fr_auto_1fr] items-center gap-3 px-4 pt-3.5 sm:px-7 sm:pt-4 pointer-events-none select-none">
      {/* Left: Hand-Inked FREEHAND Brand Mark */}
      <div
        data-interactive-ui="true"
        className="justify-self-start pointer-events-auto"
      >
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            setActiveNav('Play');
          }}
          className="group inline-flex flex-col items-start px-1 py-0.5 text-[#18181B] cursor-pointer"
        >
          <span className="font-block-display text-[15px] sm:text-[16px] leading-none tracking-[-0.03em]">
            FREEHAND
          </span>
          <svg
            width="68"
            height="6"
            viewBox="0 0 68 6"
            fill="none"
            aria-hidden="true"
            className="mt-0.5 text-[#18181B]/75 transition-colors duration-150 group-hover:text-[#16A34A]"
          >
            <path
              d="M 1 4 Q 34 1.2 67 3.4"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
            />
          </svg>
        </a>
      </div>

      {/* Center: Dummy Navigation Links in Matching Sketchbook Pill */}
      <nav
        aria-label="Primary navigation"
        data-interactive-ui="true"
        data-testid="dummy-navbar"
        className="sketch-dock hidden md:flex items-center gap-0.5 rounded-full p-1 pointer-events-auto"
      >
        {NAV_ITEMS.map((item) => {
          const active = activeNav === item;
          return (
            <a
              key={item}
              href={`#${item.toLowerCase()}`}
              onClick={(e) => {
                e.preventDefault();
                setActiveNav(item);
              }}
              className={`relative rounded-full px-3.5 py-1.5 text-[12.5px] font-medium tracking-[-0.01em] transition-colors duration-150 cursor-pointer ${
                active
                  ? 'text-[#18181B]'
                  : 'text-[#62626B] hover:text-[#18181B]'
              }`}
            >
              {active && (
                <motion.span
                  layoutId="nav-active-pill"
                  transition={{ type: 'spring', stiffness: 520, damping: 38 }}
                  className="absolute inset-0 -z-10 rounded-full bg-[#18181B]/[0.065]"
                />
              )}
              {item}
            </a>
          );
        })}
      </nav>

      {/* Right: 2-Version Mode Switcher (Canvas vs Alive) + Sound Mute */}
      <div
        data-interactive-ui="true"
        className="justify-self-end flex items-center gap-2 pointer-events-auto"
      >
        <div
          role="group"
          aria-label="Canvas Version"
          data-testid="version-toggle"
          className="sketch-dock relative flex items-center rounded-full p-1"
        >
          <button
            type="button"
            data-app-version="canvas"
            data-active={appVersion === 'canvas' ? 'true' : 'false'}
            aria-pressed={appVersion === 'canvas'}
            title="Canvas mode: draw freely + physics (V)"
            onClick={() => onVersionChange('canvas')}
            className={`relative z-10 flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] sm:text-[12.5px] font-medium tracking-[-0.01em] transition-colors duration-150 cursor-pointer ${
              appVersion === 'canvas'
                ? 'text-white'
                : 'text-[#52525B] hover:text-[#18181B]'
            }`}
          >
            {appVersion === 'canvas' && (
              <motion.span
                layoutId="version-toggle-thumb"
                transition={{ type: 'spring', stiffness: 520, damping: 36, mass: 0.78 }}
                className="absolute inset-0 -z-10 rounded-full bg-[#18181B] shadow-[0_2px_10px_-2px_rgba(24,24,27,0.45)]"
              />
            )}
            <PenTool className="h-3 w-3" />
            <span>Canvas</span>
          </button>

          <button
            type="button"
            data-app-version="alive"
            data-active={appVersion === 'alive' ? 'true' : 'false'}
            aria-pressed={appVersion === 'alive'}
            title="Alive mode: drawing off, doodles animate & roam autonomously (V)"
            onClick={() => onVersionChange('alive')}
            className={`relative z-10 flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] sm:text-[12.5px] font-medium tracking-[-0.01em] transition-colors duration-150 cursor-pointer ${
              appVersion === 'alive'
                ? 'text-white'
                : 'text-[#52525B] hover:text-[#18181B]'
            }`}
          >
            {appVersion === 'alive' && (
              <motion.span
                layoutId="version-toggle-thumb"
                transition={{ type: 'spring', stiffness: 520, damping: 36, mass: 0.78 }}
                className="absolute inset-0 -z-10 rounded-full bg-[#18181B] shadow-[0_2px_10px_-2px_rgba(24,24,27,0.45)]"
              />
            )}
            <Sparkles
              className={`h-3 w-3 ${appVersion === 'alive' ? 'text-[#4ADE80]' : ''}`}
            />
            <span>Alive</span>
          </button>
        </div>

        <button
          type="button"
          data-testid="sound-toggle"
          onClick={onToggleMute}
          aria-label={muted ? 'Unmute sound effects' : 'Mute sound effects'}
          aria-pressed={!muted}
          title={muted ? 'Unmute acoustics (M)' : 'Mute acoustics (M)'}
          className="sketch-pill flex h-8 w-8 items-center justify-center rounded-full text-[#52525B] transition-colors duration-150 hover:bg-white hover:text-[#18181B] cursor-pointer"
        >
          {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
        </button>
      </div>
    </header>
  );
}
