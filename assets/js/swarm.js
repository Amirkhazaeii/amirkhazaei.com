// Swarm type: display headings drawn as a living point cloud.
// Each [data-swarm] element keeps its real text (for screen readers, search and copy) in a
// transparent span. A canvas on top samples the same letters into points. The points swarm
// in when the page opens, keep circling their places, ripple when a slow gust passes, part
// around the cursor (lighting up in the accent palette for a moment) and flow back.
import { PALETTE, fold } from "./palette.js";
import { accentNow } from "./data.js";

const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;
const TAU = Math.PI * 2;
const STRIDE = 10; // hx, hy, x, y, vx, vy, seed, seed2, heat, delay

// Formation feel: "soft swirl" (picked in the particle lab, Dec 2026). Calmer than the first
// version: about a third of the spin, a slower pull, and smaller circling once the word is formed.
const SPEED = 0.75;   // time scale of the whole motion
const SPIN = 0.0075;  // sideways force while a point arrives (first version: 0.02)
const DIST = 0.8;     // how far from the letters the intro cloud starts
const STAGGER = 1.2;  // how spread out in time the arrivals are
const IDLE = 0.45;    // circling and gust at rest (first version: 1)
const RAMP = 1.8;     // seconds for the pull to reach full strength (first version: 0.9)
const DAMP = 0.88;    // share of velocity kept each frame (first version: 0.84)

const live = new Set();
const mouse = { x: -1e5, y: -1e5 };
let raf = 0, last = 0, listening = false;

// Lay the letters out exactly where the browser put them, then sample points inside them.
function sample(el) {
  const span = el.querySelector(".swarm-text");
  const cs = getComputedStyle(el);
  const fs = parseFloat(cs.fontSize);
  const w = Math.ceil(el.clientWidth), h = Math.ceil(el.clientHeight);
  if (!w || !h) return null;
  const off = el._off || (el._off = document.createElement("canvas"));
  off.width = w; off.height = h;
  const o = off.getContext("2d", { willReadFrequently: true });
  o.clearRect(0, 0, w, h);
  o.fillStyle = "#000";
  o.font = `${cs.fontWeight} ${fs}px ${cs.fontFamily}`;
  o.textBaseline = "alphabetic";
  const m = o.measureText("Hg");
  const ascent = Number.isFinite(m.fontBoundingBoxAscent) ? m.fontBoundingBoxAscent : fs * 0.93;

  const range = document.createRange();
  const base = el.getBoundingClientRect();
  const walker = document.createTreeWalker(span, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent;
    for (let i = 0; i < text.length; i++) {
      if (text[i] === " ") continue;
      range.setStart(node, i); range.setEnd(node, i + 1);
      const r = range.getClientRects()[0];
      if (!r || !r.width) continue;
      o.fillText(text[i], r.left - base.left, r.top - base.top + ascent);
    }
  }

  // jittered grid: even coverage without looking like a grid
  const step = Math.max(1.25, fs / 34);
  const data = o.getImageData(0, 0, w, h).data;
  const pad = Math.round(fs * 0.6);
  const pts = [];
  for (let y = step / 2; y < h; y += step) {
    for (let x = step / 2; x < w; x += step) {
      const jx = x + (Math.random() - 0.5) * step * 0.6;
      const jy = y + (Math.random() - 0.5) * step * 0.6;
      const ix = Math.min(w - 1, Math.max(0, jx | 0)), iy = Math.min(h - 1, Math.max(0, jy | 0));
      if (data[(iy * w + ix) * 4 + 3] > 120) pts.push(jx + pad, jy + pad);
    }
  }
  return { pts, w, h, pad, fs, step };
}

function build(el, intro) {
  const s = sample(el);
  if (!s) return;
  const old = el._sw;
  const n = s.pts.length / 2;
  const P = new Float32Array(n * STRIDE);
  for (let i = 0; i < n; i++) {
    const o = i * STRIDE;
    const hx = s.pts[i * 2], hy = s.pts[i * 2 + 1];
    P[o] = hx; P[o + 1] = hy;
    P[o + 6] = Math.random(); P[o + 7] = Math.random();
    if (old && i < old.n) {
      // keep the swarm where it was; the points just find their new places
      const q = i * STRIDE;
      P[o + 2] = old.P[q + 2] + (s.pad - old.pad); P[o + 3] = old.P[q + 3] + (s.pad - old.pad);
      P[o + 4] = old.P[q + 4]; P[o + 5] = old.P[q + 5];
    } else if (intro && !REDUCED) {
      // start as a loose cloud drifting in from the left, then condense into the letters
      const a = Math.random() * TAU, r = s.fs * (0.6 + Math.random() * 2.2) * DIST;
      P[o + 2] = hx - s.fs * 1.6 * DIST + Math.cos(a) * r;
      P[o + 3] = hy + Math.sin(a) * r * 0.5;
      P[o + 4] = Math.random() * 2; P[o + 5] = (Math.random() - 0.5) * 2;
      P[o + 9] = (0.05 + (hx / (s.w + 2 * s.pad)) * 0.55 + Math.random() * 0.35) * STAGGER;
    } else {
      P[o + 2] = hx; P[o + 3] = hy;
    }
  }
  const canvas = el.querySelector("canvas");
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cw = s.w + 2 * s.pad, ch = s.h + 2 * s.pad;
  canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr);
  canvas.style.width = cw + "px"; canvas.style.height = ch + "px";
  canvas.style.left = canvas.style.top = -s.pad + "px";
  el._sw = { ...s, P, n, cw, ch, dpr, t0: old ? old.t0 : performance.now() };
}

function step(el, dt, now) {
  const S = el._sw;
  if (!S) return;
  const k = Math.min(3, dt * 60 * SPEED), kr = Math.min(3, dt * 60);
  const t = now / 1000;
  const life = ((now - S.t0) / 1000) * SPEED;
  const rect = el.getBoundingClientRect();
  const mx = mouse.x - rect.left + S.pad, my = mouse.y - rect.top + S.pad;
  const R = S.fs * 1.1, R2 = R * R, push = S.fs * 0.11;
  const orbit = S.step * 0.32 * IDLE;
  // a slow gust crosses the word every nine seconds
  const gust = ((t % 9) / 9) * 1.8 - 0.4;
  const gAmp = S.fs * 0.04 * IDLE;
  const damp = Math.pow(DAMP, k), cool = Math.pow(0.95, kr);
  const P = S.P, W = S.cw;
  for (let i = 0; i < S.n; i++) {
    const o = i * STRIDE;
    const sd = P[o + 6], sd2 = P[o + 7], ph = sd * TAU;
    let x = P[o + 2], y = P[o + 3], vx = P[o + 4], vy = P[o + 5];
    const wait = P[o + 9] - life;
    let ax, ay;
    if (wait > 0) {
      // still part of the loose cloud: wander on a slow flow
      ax = Math.sin(y * 0.03 + t * 1.3 + ph) * 0.12;
      ay = Math.cos(x * 0.03 - t * 1.1 + ph) * 0.12;
    } else {
      const hx = P[o], hy = P[o + 1];
      const g = hx / W - gust;
      const gw = Math.exp(-g * g * 60) * gAmp;
      const tx = hx + Math.cos(t * (0.6 + sd2) + ph) * orbit + Math.sin(ph * 3) * gw;
      const ty = hy + Math.sin(t * (0.8 + sd2 * 0.7) + ph) * orbit + Math.cos(ph * 3) * gw;
      // the pull ramps up after a point joins, and a gentle sideways term makes the arrival swirl
      const ramp = Math.min(1, -wait / RAMP);
      const kk = 0.008 + 0.04 * ramp;
      const dx = tx - x, dy = ty - y;
      ax = dx * kk - dy * SPIN * (1 - ramp);
      ay = dy * kk + dx * SPIN * (1 - ramp);
    }
    const ex = x - mx, ey = y - my, d2 = ex * ex + ey * ey;
    if (d2 < R2) {
      const d = Math.sqrt(d2) || 1, f = 1 - d / R, F = f * f * push;
      ax += (ex / d) * F; ay += (ey / d) * F;
      P[o + 8] = Math.min(1, P[o + 8] + f * 0.3 * kr);
    }
    vx = (vx + ax * k) * damp; vy = (vy + ay * k) * damp;
    P[o + 2] = x + vx * k; P[o + 3] = y + vy * k;
    P[o + 4] = vx; P[o + 5] = vy;
    P[o + 8] *= cool;
  }
}

function draw(el) {
  const S = el._sw;
  if (!S) return;
  const canvas = el.querySelector("canvas");
  const ctx = canvas.getContext("2d");
  ctx.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
  ctx.clearRect(0, 0, S.cw, S.ch);
  const ink = getComputedStyle(el).color;
  const P = S.P, r0 = S.step * 0.3;
  // pass 0 draws the calm points in ink; passes 1..7 draw the points the cursor stirred, in
  // palette colours close to the page accent (so the trail drifts along with it)
  const base = accentNow(), last = PALETTE.length - 1;
  for (let pass = 0; pass <= PALETTE.length; pass++) {
    ctx.beginPath();
    let any = false;
    for (let i = 0; i < S.n; i++) {
      const o = i * STRIDE;
      let slot = 0;
      if (P[o + 8] > 0.3) {
        slot = 1 + Math.round(fold(base + (P[o + 6] - 0.5) * 0.35) * last);
      }
      if (slot !== pass) continue;
      const x = P[o + 2], y = P[o + 3], r = r0 * (0.75 + P[o + 7] * 0.6);
      ctx.moveTo(x + r, y);
      ctx.arc(x, y, r, 0, TAU);
      any = true;
    }
    if (!any) continue;
    ctx.fillStyle = pass ? PALETTE[pass - 1] : ink;
    ctx.fill();
  }
}

function tick(now) {
  const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
  last = now;
  let any = false;
  for (const el of live) {
    if (!el._visible) continue;
    any = true;
    step(el, dt, now);
    draw(el);
  }
  raf = any ? requestAnimationFrame(tick) : 0;
}
function wake() {
  if (REDUCED || raf) return;
  last = performance.now();
  raf = requestAnimationFrame(tick);
}

function listen() {
  if (listening) return;
  listening = true;
  const set = (e) => { mouse.x = e.clientX; mouse.y = e.clientY; };
  const away = () => { mouse.x = mouse.y = -1e5; };
  window.addEventListener("pointermove", set, { passive: true });
  window.addEventListener("pointerdown", set, { passive: true });
  window.addEventListener("pointerup", (e) => { if (e.pointerType !== "mouse") away(); }, { passive: true });
  document.documentElement.addEventListener("pointerleave", away);
  window.addEventListener("blur", away);
}

export function swarmify(root = document) {
  listen();
  const els = [...root.querySelectorAll("[data-swarm]:not(.swarm)")];
  els.forEach((el) => {
    el.classList.add("swarm");
    const span = document.createElement("span");
    span.className = "swarm-text";
    span.innerHTML = el.innerHTML;
    const canvas = document.createElement("canvas");
    canvas.setAttribute("aria-hidden", "true");
    el.replaceChildren(span, canvas);
  });
  // wait for Roboto Mono so the points trace the right letterforms
  (document.fonts ? document.fonts.ready : Promise.resolve()).then(() => {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => { e.target._visible = e.isIntersecting; });
      wake();
    });
    els.forEach((el) => {
      build(el, true);
      el.classList.add("ready");
      live.add(el);
      io.observe(el);
      if (REDUCED) draw(el);
      let pending = 0;
      new ResizeObserver(() => {
        cancelAnimationFrame(pending);
        pending = requestAnimationFrame(() => { build(el, false); if (REDUCED) draw(el); });
      }).observe(el);
    });
    wake();
  });
}
