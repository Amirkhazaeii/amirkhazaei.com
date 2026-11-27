// Accent colours: Apple's dark-mode system colours, from green round to pink.
// Red, orange and yellow are left out on purpose. Colours drift slowly back and forth
// along this list (a ping-pong, so they never jump from pink straight to green).
// The home field shader receives this same list as a uniform; site.css only holds the
// starting values of --accent, --accent-2 and --accent-3.
export const PALETTE = [
  "#30D158", // green
  "#63E6E2", // mint
  "#64D2FF", // cyan
  "#0A84FF", // blue
  "#5E5CE6", // indigo
  "#BF5AF2", // purple
  "#FF375F", // pink
];

export const RGB = PALETTE.map((h) => {
  const n = parseInt(h.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
});

// Seconds for one sweep from green to pink (and as long again to come back).
export const DRIFT = 90;

// Seconds on the wall clock, folded into one full there-and-back cycle. Every page and
// canvas reads the same clock, so colours stay in step across pages.
export const clock = () => (Date.now() / 1000) % (2 * DRIFT);

// Colour at position u, where u = 0 is green, 1 is pink, 2 is green again, and so on.
export function paletteAt(u) {
  let v = u % 2;
  if (v < 0) v += 2;
  if (v > 1) v = 2 - v;
  const x = v * (RGB.length - 1);
  const i = Math.min(RGB.length - 2, Math.floor(x)), f = x - i;
  const a = RGB[i], b = RGB[i + 1];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}

export const css = ([r, g, b]) => `rgb(${Math.round(r * 255)} ${Math.round(g * 255)} ${Math.round(b * 255)})`;

// Fold any position into 0..1 (0 green, 1 pink), the same way paletteAt does.
export const fold = (u) => { let v = u % 2; if (v < 0) v += 2; return v > 1 ? 2 - v : v; };

// Where a project sits in the palette right now. The first projects (by recency) get hand-
// picked, clearly different colours: green, blue, purple, cyan, then indigo, mint, pink.
// Any further ones are spread by the golden ratio. Each project breathes gently around its
// own colour on a one-minute cycle instead of travelling the whole palette.
const SLOTS = [0.04, 0.5, 0.83, 0.28, 0.66, 0.15, 0.96];
export const projectBase = (rank) => (rank < SLOTS.length ? SLOTS[rank] : (0.06 + rank * 0.618) % 1);
export const projectHue = (rank, t = clock()) =>
  projectBase(rank) + 0.045 * Math.sin(2 * Math.PI * (t / 60 + rank * 0.13));

// The page accent when no project is in focus: a slow sweep from green to just short of pink
// and back, so the smallest dots never read as red.
export const sweepHue = (t = clock()) => fold(t / DRIFT) * 0.9;
