import type { InkOption } from '../types/sketch';

export const GRID_THEME = {
  paperBase: '#FCFCFA',
  gridLine: 'rgba(24, 24, 27, 0.072)',
  gridSizePx: 28,
} as const;

export const INK_OPTIONS: readonly InkOption[] = [
  {
    id: 'jet',
    name: 'Jet Ink',
    hex: '#18181B',
    ringHex: 'rgba(24, 24, 27, 0.3)',
    shortcut: 'Q',
  },
  {
    id: 'portal',
    name: 'Portal Green',
    hex: '#16A34A',
    ringHex: 'rgba(22, 163, 74, 0.36)',
    shortcut: 'W',
  },
  {
    id: 'pink',
    name: 'Arcade Pink',
    hex: '#EC4899',
    ringHex: 'rgba(236, 72, 153, 0.36)',
    shortcut: 'E',
  },
  {
    id: 'cyan',
    name: 'Cyber Cyan',
    hex: '#0284C7',
    ringHex: 'rgba(2, 132, 199, 0.36)',
    shortcut: 'A',
  },
  {
    id: 'gold',
    name: 'Arcade Gold',
    hex: '#F59E0B',
    ringHex: 'rgba(245, 158, 11, 0.38)',
    shortcut: 'S',
  },
  {
    id: 'violet',
    name: 'Grape Violet',
    hex: '#7C3AED',
    ringHex: 'rgba(124, 58, 237, 0.36)',
    shortcut: 'D',
  },
] as const;

export const INK_HEX = {
  jet: '#18181B',
  portal: '#16A34A',
  portalLime: '#84CC16',
  portalBright: '#4ADE80',
  pink: '#EC4899',
  pinkSoft: '#F9A8D4',
  cyan: '#0284C7',
  rickHair: '#7DD3FC',
  gold: '#F59E0B',
  yellowBright: '#FACC15',
  violet: '#7C3AED',
  bmoTeal: '#5EEAD4',
  bmoTealDark: '#0D9488',
  gameboyScreen: '#BEF264',
  gameboyShell: '#E4E4E7',
  pickleGreen: '#65A30D',
  pickleLight: '#A3E635',
  skinWarm: '#FDE68A',
  skinLight: '#FEF3C7',
  white: '#FFFFFF',
  coral: '#FB7185',
} as const;
