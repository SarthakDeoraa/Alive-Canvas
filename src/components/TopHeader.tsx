import { Volume2, VolumeX } from 'lucide-react';

interface TopHeaderProps {
  muted: boolean;
  onToggleMute: () => void;
}

/**
 * Whisper-quiet top overlay: zero telemetry pills or clutter,
 * just a single discreet acoustics toggle in the top-right corner.
 */
export function TopHeader({ muted, onToggleMute }: TopHeaderProps) {
  return (
    <header className="fixed inset-x-0 top-0 z-30 flex items-center justify-end px-5 pt-4 sm:px-7 sm:pt-5 pointer-events-none select-none">
      <div data-interactive-ui="true" className="pointer-events-auto">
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
