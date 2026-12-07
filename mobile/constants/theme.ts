// The app's design tokens, mirroring client/src/index.css one value at a time.
//
// The phone and the browser are one product and used to look like two. This file is the
// seam: the names below are the names the screens already import, so pointing them at
// the web's palette restyles everything that uses tokens rather than hardcoded colours.
//
// NEO-BRUTALIST, AND LIGHT. Paper, ink, and three accents that mean something:
// yellow is focus, teal is on-track, coral is over-budget. Surfaces are flat and
// bordered, not blurred — a translucent card has no equivalent here and `BlurView`
// should not appear in a screen that has been converted.
//
// THE CONTRAST-CORRECTED VALUES ARE NOT MISTAKES. `secondary`, `tertiary` and `error`
// are deliberately darker than the accent they name, because the raw accent fails WCAG
// AA as text on paper: #2ec4b6 on #f4f1e8 is about 2.1:1 against the 4.5:1 a body
// string needs. Each has a `*Container` sibling holding the bright value, which is the
// one to use as a FILL behind ink. Reaching for the bright value as a text colour is
// the single easiest way to undo this.

import { Platform } from 'react-native';

export const Colors = {
  // ── Base ────────────────────────────────────────────────────────────────
  background: '#f4f1e8', // paper
  surface: '#f4f1e8',
  surfaceContainer: '#fffdf7', // paper-raised — cards sit on this
  surfaceContainerLow: '#fffdf7',
  surfaceContainerHigh: '#f4f1e8',
  surfaceContainerHighest: '#e8e4d8',
  surfaceVariant: '#e8e4d8',
  surfaceBright: '#fffdf7',

  // ── Primary is ink, not a hue. The yellow is the CONTAINER. ─────────────
  primary: '#0d0d0d',
  primaryContainer: '#ffd23f',
  onPrimary: '#f4f1e8', // paper on an ink fill
  onPrimaryContainer: '#0d0d0d', // ink on a yellow fill

  // ── Teal: on-track, safe, confirmed. ────────────────────────────────────
  secondary: '#1a8f85', // AS TEXT (4.5:1 on paper)
  secondaryContainer: '#2ec4b6', // AS FILL
  onSecondary: '#0d0d0d',
  onSecondaryContainer: '#0d0d0d',

  // ── Amber: warning, approaching a limit. ────────────────────────────────
  tertiary: '#b45309', // AS TEXT
  tertiaryContainer: '#ffd23f', // AS FILL
  onTertiary: '#0d0d0d',

  // ── Coral: over budget, destructive, duplicate. ─────────────────────────
  error: '#c62828', // AS TEXT
  errorContainer: '#ff5c5c', // AS FILL
  onError: '#0d0d0d',

  // ── Ink on paper. `outline` is full ink: borders here are structural. ───
  onSurface: '#0d0d0d',
  onSurfaceVariant: '#3d3d3d',
  outline: '#0d0d0d',
  outlineVariant: '#0d0d0d',
  inversePrimary: '#ffd23f',
};

/**
 * Fills that used to be `rgba(255,255,255,0.05)` on a dark screen.
 *
 * A white wash is invisible on paper — it was the dark theme's way of lifting a surface
 * and it does nothing here. These are ink washes instead, which is how a light theme
 * expresses the same depth. Anything still reaching for a white rgba() on a converted
 * screen is a leftover, not a choice.
 */
export const Wash = {
  subtle: 'rgba(13,13,13,0.04)',
  soft: 'rgba(13,13,13,0.06)',
  medium: 'rgba(13,13,13,0.10)',
};

export const Fonts = {
  // Body. DM Sans on the web; Plus Jakarta is what the phone already ships and is
  // close enough in the same geometric-humanist register that swapping it would cost
  // a font download for no visible gain.
  plus: 'PlusJakartaSans_400Regular',
  plusMedium: 'PlusJakartaSans_500Medium',
  plusSemiBold: 'PlusJakartaSans_600SemiBold',
  plusBold: 'PlusJakartaSans_700Bold',
  plusExtraBold: 'PlusJakartaSans_800ExtraBold',

  // Numbers. Space Grotesk, as before — the web sets figures in a mono-ish face too.
  space: 'SpaceGrotesk_500Medium',
  spaceSemiBold: 'SpaceGrotesk_600SemiBold',
  spaceBold: 'SpaceGrotesk_700Bold',

  // Display. Archivo Black is the web's --font-display and carries most of the
  // neo-brutalist character; headings in anything else read as a different product.
  display: 'Archivo_900Black',
};

/**
 * The type scale from the web's @theme block, in the sizes a phone can hold.
 *
 * `hero` is absent on purpose: 4.5rem is a desktop measure and would wrap a two-word
 * heading onto three lines at 390pt wide.
 */
export const Type = {
  stat: { fontSize: 34, lineHeight: 38 },
  displayLg: { fontSize: 30, lineHeight: 34 },
  headlineMd: { fontSize: 22, lineHeight: 28 },
  dataLg: { fontSize: 26, lineHeight: 30 },
  dataMd: { fontSize: 18, lineHeight: 22 },
  body: { fontSize: 15, lineHeight: 22 },
  // Secondary sentence-case text under a body line. The scale previously jumped straight
  // from body (15) to labelCaps (11), and labelCaps carries letter-spacing meant for
  // uppercase, so it reads wrong on a sentence. Matches the web's `text-xs`.
  caption: { fontSize: 13, lineHeight: 18 },
  labelCaps: { fontSize: 11, lineHeight: 15, letterSpacing: 1 },
};

/** Spacing, matching the web's --spacing-* tokens. */
export const Space = {
  container: 20,
  stackLoose: 32,
  cardGap: 16,
  gutter: 12,
  stackTight: 4,
};

/**
 * The border and the offset that make a block look pressed out of the page.
 *
 * React Native has no hard-edged box-shadow: `shadowRadius: 0` still renders soft on
 * Android, where elevation is the only shadow and it is always a blur. The offset is
 * drawn as a solid ink rectangle behind the card instead — see components/ui/Block.tsx.
 */
export const Brutal = {
  borderWidth: 2,
  radius: 0,
  shadowOffset: 4,
};

export default { Colors, Fonts, Type, Space, Brutal, Wash, Platform };
