import type { RefObject } from 'react';
import { motion } from 'motion/react';

interface HeroContentProps {
  heroRef: RefObject<HTMLDivElement | null>;
}

/**
 * Hand-inked stacked block wordmark inspired by classic indie comic/zine title cards:
 * chunky pen-textured FREE / HAND lettering with tiny sketched mascots perched around
 * the letterforms, grounded by fine ink grass ticks and one quiet serif caption.
 */
export function HeroContent({ heroRef }: HeroContentProps) {
  return (
    <div className="fixed inset-0 flex flex-col items-center justify-center px-6 pb-16 sm:pb-20 pointer-events-none select-none">
      <motion.div
        ref={heroRef}
        initial={{ opacity: 0, scale: 0.985 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
        className="relative z-10 flex flex-col items-center text-center pointer-events-none w-full max-w-[660px]"
      >
        <svg
          viewBox="0 0 680 315"
          className="w-full max-w-[610px] h-auto overflow-visible"
          role="img"
          aria-label="FREEHAND"
        >
          <defs>
            {/* Subtle organic pen-ink edge wobble so block letters feel hand-drawn */}
            <filter id="ink-rough" x="-5%" y="-5%" width="110%" height="110%">
              <feTurbulence
                type="fractalNoise"
                baseFrequency="0.032"
                numOctaves="3"
                seed="7"
                result="noise"
              />
              <feDisplacementMap
                in="SourceGraphic"
                in2="noise"
                scale="2.6"
                xChannelSelector="R"
                yChannelSelector="G"
              />
            </filter>

            {/* Fine crosshatch marker-ink paper texture inside the solid black letters */}
            <pattern
              id="ink-hatch"
              width="7"
              height="7"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(28)"
            >
              <rect width="7" height="7" fill="#17171A" />
              <line
                x1="0"
                y1="0"
                x2="0"
                y2="7"
                stroke="#29292E"
                strokeWidth="1.25"
              />
              <line
                x1="3.5"
                y1="0"
                x2="3.5"
                y2="7"
                stroke="#111113"
                strokeWidth="0.9"
              />
            </pattern>
          </defs>

          {/* Monumental Stacked Block Letterforms: FREE over HAND */}
          <g filter="url(#ink-rough)">
            <text
              x="340"
              y="148"
              textAnchor="middle"
              fill="url(#ink-hatch)"
              stroke="#141416"
              strokeWidth="2.5"
              strokeLinejoin="round"
              className="font-block-display"
              style={{
                fontSize: '132px',
                letterSpacing: '-0.03em',
              }}
            >
              FREE
            </text>
            <text
              x="340"
              y="264"
              textAnchor="middle"
              fill="url(#ink-hatch)"
              stroke="#141416"
              strokeWidth="2.5"
              strokeLinejoin="round"
              className="font-block-display"
              style={{
                fontSize: '132px',
                letterSpacing: '-0.025em',
              }}
            >
              HAND
            </text>
          </g>

          {/* Ground baseline + sketchy hand-inked grass tufts anchoring the wordmark */}
          <g
            stroke="#18181B"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          >
            <path d="M 64 268 Q 200 266 340 268 T 618 267" />
            <path d="M 102 267 L 99 259 M 106 267 L 109 261" />
            <path d="M 228 267 L 225 260 M 232 267 L 235 262" />
            <path d="M 412 267 L 409 260 M 417 267 L 420 261" />
            <path d="M 556 267 L 554 259 M 560 267 L 564 261" />
          </g>

          {/* Character 1 (Left): Friendly chunky horned sketchbook buddy sitting by F/H */}
          <g
            transform="translate(106, 206)"
            stroke="#18181B"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            {/* Little horns */}
            <path d="M -24 -40 Q -34 -50 -27 -56 Q -18 -51 -16 -41" fill="#FFFFFF" />
            <path d="M 18 -42 Q 26 -54 32 -47 Q 30 -37 22 -35" fill="#FFFFFF" />
            {/* Round body */}
            <path
              d="M -36 58 C -42 18 -38 -24 -22 -40 C -8 -52 14 -50 26 -36 C 40 -18 42 22 36 58 Z"
              fill="#FFFFFF"
            />
            {/* Crossbody sketch strap */}
            <path d="M -36 -4 L 38 14 L 37 25 L -37 7 Z" fill="#E4E4E7" />
            <circle cx="-12" cy="8" r="3.5" fill="#FFFFFF" />
            {/* Happy eyes + tiny smile */}
            <path d="M -12 -22 L -12 -16" />
            <path d="M 12 -22 L 12 -16" />
            <path d="M -3 -16 Q 0 -11 4 -16" fill="none" />
            {/* Little sitting feet */}
            <path d="M -20 58 C -22 65 -6 66 -4 58" fill="#FFFFFF" />
            <path d="M 12 58 C 12 65 28 65 28 58" fill="#FFFFFF" />
          </g>

          {/* Character 2 (Top-Left of R): Little explorer in a bucket hat perched on FREE */}
          <g
            transform="translate(248, 52)"
            stroke="#18181B"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            {/* Dangling little legs over top bar */}
            <path d="M -8 24 L -12 42 L -4 44" fill="none" />
            <path d="M 8 24 L 11 41 L 19 42" fill="none" />
            {/* Small torso */}
            <path d="M -14 8 C -16 20 -12 27 0 27 C 12 27 16 20 14 8 Z" fill="#FFFFFF" />
            {/* Head */}
            <circle cx="0" cy="-4" r="14.5" fill="#FFFFFF" />
            {/* Floppy adventurer hat */}
            <path d="M -24 -12 Q 0 -7 24 -12 Q 16 -17 13 -32 L -12 -32 Q -16 -17 -24 -12 Z" fill="#FFFFFF" />
            <path d="M -14 -16 Q 0 -13 14 -16" fill="none" strokeWidth="1.8" />
            {/* Happy closed eyes & smile */}
            <path d="M -7 -5 Q -4 -8 -1 -5" fill="none" strokeWidth="1.8" />
            <path d="M 3 -5 Q 6 -8 9 -5" fill="none" strokeWidth="1.8" />
            <path d="M -2 1 Q 1 4 4 1" fill="none" strokeWidth="1.7" />
          </g>

          {/* Character 3 (Top-Right of E): Tiny mischievous sprout-cat peeking over edge */}
          <g
            transform="translate(502, 54)"
            stroke="#18181B"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path
              d="M -19 10 C -20 -6 -13 -16 -6 -14 L -3 -24 L 4 -14 C 14 -14 21 -4 19 10 Z"
              fill="#FFFFFF"
            />
            <circle cx="-6" cy="-2" r="1.5" fill="#18181B" stroke="none" />
            <circle cx="6" cy="-2" r="1.5" fill="#18181B" stroke="none" />
            <path d="M -2 2 Q 0 5 2 2" fill="none" strokeWidth="1.7" />
            {/* Tiny paws gripping the letter */}
            <circle cx="-13" cy="10" r="3.4" fill="#FFFFFF" />
            <circle cx="13" cy="10" r="3.4" fill="#FFFFFF" />
          </g>

          {/* Character 4 (Bottom-Right beside D): Tiny eyepatch pup sitting cool on the baseline */}
          <g
            transform="translate(576, 232)"
            stroke="#18181B"
            strokeWidth="2.3"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            {/* Pointy ears & fluffy body */}
            <path
              d="M -22 34 L -24 -6 L -18 -24 L -7 -14 Q 0 -17 7 -14 L 18 -24 L 24 -6 L 22 34 Z"
              fill="#FFFFFF"
            />
            {/* Cool eyepatch */}
            <path d="M -23 -4 L 23 2" strokeWidth="2" />
            <path d="M -16 -4 C -16 6 -4 6 -4 -2 Z" fill="#18181B" />
            {/* Right eye & tiny snout */}
            <circle cx="10" cy="1" r="2" fill="#18181B" stroke="none" />
            <path d="M -1 6 L 3 6 L 1 8 Z" fill="#18181B" />
            <path d="M -3 11 Q 1 14 5 11" fill="none" strokeWidth="1.7" />
            {/* Little sitting paws */}
            <path d="M -12 34 L -12 24 M 12 34 L 12 24" strokeWidth="1.9" />
          </g>

          {/* Tiny playful color spark accents echoing the lively pops in the reference */}
          <g>
            {/* Warm gold flame/spark near top-right */}
            <path
              d="M 556 106 C 559 98 564 102 562 110 C 566 108 567 116 560 118 C 553 118 552 111 556 106 Z"
              fill="#F59E0B"
              stroke="#18181B"
              strokeWidth="1.4"
              strokeLinejoin="round"
            />
            {/* Tiny pink spark on top-left */}
            <path
              d="M 152 104 L 154 97 L 156 104 L 163 106 L 156 108 L 154 115 L 152 108 L 145 106 Z"
              fill="#EC4899"
              stroke="#18181B"
              strokeWidth="1.2"
              strokeLinejoin="round"
            />
            {/* Tiny portal-green star near right character */}
            <path
              d="M 594 148 L 596 142 L 598 148 L 604 150 L 598 152 L 596 158 L 594 152 L 588 150 Z"
              fill="#16A34A"
              stroke="#18181B"
              strokeWidth="1.2"
              strokeLinejoin="round"
            />
          </g>
        </svg>

        {/* Single quiet understated serif caption underneath — zero AI slop */}
        <p className="font-caption-serif mt-3 text-[15px] sm:text-[16.5px] tracking-[-0.005em] text-[#27272A]">
          A small playground for restless pens.
        </p>
      </motion.div>
    </div>
  );
}
