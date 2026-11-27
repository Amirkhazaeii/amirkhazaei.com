// Dot-matrix display type, in the spirit of Nothing's Ndot face, drawn from Roboto Mono.
// Each [data-dots] element keeps its real text (for screen readers, search and copy) in a
// transparent span, and a canvas on top draws the same lines as a grid of dots. The dots
// switch on in a quick scan when the heading first appears.
const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;

function draw(el, progress = 1) {
  const span = el.querySelector(".dots-text");
  const canvas = el.querySelector("canvas");
  const cs = getComputedStyle(el);
  const fontSize = parseFloat(cs.fontSize);
  const w = el.clientWidth, h = el.clientHeight;
  if (!w || !h) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  canvas.style.width = w + "px"; canvas.style.height = h + "px";

  // dot pitch: roughly 11 dots per cap height, like a coarse LED matrix
  const pitch = Math.max(3, fontSize / 11);
  const cols = Math.ceil(w / pitch), rows = Math.ceil(h / pitch);
  const off = el._off || (el._off = document.createElement("canvas"));
  off.width = cols; off.height = rows;
  const o = off.getContext("2d", { willReadFrequently: true });
  o.clearRect(0, 0, cols, rows);
  o.fillStyle = "#000";
  o.font = `${cs.fontWeight} ${fontSize / pitch}px ${cs.fontFamily}`;
  o.textBaseline = "alphabetic";

  // lay the text out line by line, exactly where the browser put each line
  const range = document.createRange();
  const base = el.getBoundingClientRect();
  const walker = document.createTreeWalker(span, NodeFilter.SHOW_TEXT);
  const lines = new Map();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent;
    for (let i = 0; i < text.length; i++) {
      range.setStart(node, i); range.setEnd(node, i + 1);
      const r = range.getClientRects()[0];
      if (!r || !r.width) continue;
      const key = Math.round(r.top - base.top);
      if (!lines.has(key)) lines.set(key, []);
      lines.get(key).push({ ch: text[i], x: r.left - base.left, b: r.bottom - base.top });
    }
  }
  for (const glyphs of lines.values()) {
    for (const g of glyphs) {
      // baseline sits about 22% of the line box above its bottom edge
      o.fillText(g.ch, g.x / pitch, (g.b - fontSize * 0.26) / pitch);
    }
  }
  const data = o.getImageData(0, 0, cols, rows).data;

  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = cs.color;
  const rDot = pitch * 0.42;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const a = data[(y * cols + x) * 4 + 3];
      if (a < 110) continue;
      // scan from left to right with a little jitter
      const t = (x / cols) * 0.8 + ((x * 7 + y * 13) % 10) / 50;
      if (t > progress) continue;
      ctx.beginPath();
      ctx.arc((x + 0.5) * pitch, (y + 0.5) * pitch, rDot, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

export function dotify(root = document) {
  const els = [...root.querySelectorAll("[data-dots]:not(.dots)")];
  els.forEach((el) => {
    el.classList.add("dots");
    const span = document.createElement("span");
    span.className = "dots-text";
    span.innerHTML = el.innerHTML;
    el.replaceChildren(span, Object.assign(document.createElement("canvas"), { ariaHidden: "true" }));
  });
  const all = [...root.querySelectorAll(".dots")];
  const start = () => {
    all.forEach((el) => {
      el.classList.add("ready");
      if (REDUCED) { draw(el, 1); return; }
      const t0 = performance.now();
      const tick = (now) => {
        const p = Math.min(1, (now - t0) / 700);
        draw(el, p);
        if (p < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  };
  // wait for Roboto Mono so the dots trace the right letterforms
  (document.fonts ? document.fonts.ready : Promise.resolve()).then(start);
  let pending = 0;
  new ResizeObserver(() => {
    cancelAnimationFrame(pending);
    pending = requestAnimationFrame(() => all.forEach((el) => el.classList.contains("ready") && draw(el, 1)));
  }).observe(document.documentElement);
  // redraw in the new ink colour when the theme changes
  // (again after the colour transition, since the new ink colour settles over ~0.4 s)
  document.addEventListener("themechange", () => {
    all.forEach((el) => draw(el, 1));
    setTimeout(() => all.forEach((el) => draw(el, 1)), 450);
  });
}
