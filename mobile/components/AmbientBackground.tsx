// Neo-brutalism has no soft light, so there are no ambient blur-blobs to draw.
// (docs/Design.md: "nothing floats, nothing glows".)
//
// This drew three 10%-opacity colour blobs from the old dark palette — periwinkle,
// mint and peach — as a glow behind every screen. That is the opposite of a flat
// paper surface with hard ink edges, and the colours were not even in the new palette.
//
// Mirrors client/src/components/AmbientBackground.jsx, which returns null for the same
// reason. Kept as a component rather than deleted because app/_layout.tsx mounts it;
// returning the blobs is a one-line revert if the glow direction ever comes back.
//
// The page background is NOT painted here any more. It comes from APP_NAV_THEME in
// app/_layout.tsx, so there is exactly one place that decides what colour the app is.
export default function AmbientBackground() {
  return null;
}
