// Neo-brutalism has no soft light, so there are no ambient blur-blobs to draw.
// (docs/Design.md: "nothing floats, nothing glows".)
//
// Kept as a component rather than deleted because App.jsx mounts it and the v1
// screens reference it too; returning null is a one-line revert if the glow
// direction ever comes back.
export default function AmbientBackground() {
  return null;
}
