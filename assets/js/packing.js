// Home page: a floating circle packing of point clouds, drawn as one Three.js Points cloud.
// Each project is a swarm of light points that stipples its cover image: more points where
// the image is bright. The points swarm in, circle their places,
// ripple when a slow gust crosses the screen, part around the cursor (lighting up in the
// accent palette for a moment) and flow back. Hovering a bubble fills it with every point in the image's own
// colours. The most recently active project is the biggest bubble and each older one is a
// step smaller. Each project has its own colour from the accent palette (its outline, label
// dot and index dot), and all of them drift slowly along the palette together. A few empty rings fill out the packing, and faint dust drifts behind it all.
import * as THREE from "three";
import { projectUrl, asset, esc, statusLabel } from "./data.js";
import { RGB, paletteAt, css, clock, projectHue, sweepHue } from "./palette.js";

const MAX = 24;                 // bubbles the shader can address; must match the arrays below
const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;
const TONE = 256;               // cover images are sampled on a 256 x 256 grid

const vert = /* glsl */ `
  uniform vec4 bubbles[${MAX}];   // x, y, radius (CSS px, y down), point spacing in unit-disc coords
  uniform vec4 state[${MAX}];     // hover, appear, dim, spin direction
  uniform vec4 tint[${MAX}];      // the bubble's palette colour (rgb) and its palette position
  uniform vec3 pal[7];            // the accent palette, green round to pink
  uniform float hue;              // palette position of the shared clock
  uniform vec2 view;
  uniform vec2 mouse;
  uniform float time, dpr, motion, intro;
  uniform vec3 ink, line, dust;
  attribute vec4 aSeed;
  attribute vec3 aColor;
  attribute vec2 aInfo;           // bubble index, kind (0 image, 1 outline, 2 empty ring, 3 dust)
  varying vec4 vCol;
  varying float vSize;

  // colour at palette position u, sweeping there and back (0 green, 1 pink, 2 green)
  vec3 palAt(float u) {
    float v = mod(u, 2.0);
    if (v > 1.0) v = 2.0 - v;
    float x = v * 6.0;
    int i = int(min(floor(x), 5.0));
    return mix(pal[i], pal[i + 1], x - float(i));
  }

  void main() {
    float t = time * motion;
    vec3 wake = palAt(hue + (aSeed.y - 0.5) * 0.4);   // the colour this point shows when the cursor stirs it
    int kind = int(aInfo.y + 0.5);
    vec2 p; vec3 col; float size; float alpha; float hov = 0.0;
    // a slow gust sweeps diagonally across the screen every ten seconds
    float gpos = fract(time / 10.0) * 2.4 - 0.7;

    if (kind == 3) {
      vec2 span = view + 40.0;
      vec2 drift = vec2(0.4 + aSeed.x, (aSeed.y - 0.5) * 0.6) * 6.0 * t;
      vec2 wob = 16.0 * vec2(sin(t * 0.21 + aSeed.z * 6.283 + position.y * 4.0),
                             cos(t * 0.17 + aSeed.w * 6.283 + position.x * 4.0));
      p = mod(position.xy * span + drift + wob, span) - 20.0;
      col = dust; size = 1.1 + aSeed.w * 1.3; alpha = intro;
    } else {
      int i = int(aInfo.x + 0.5);
      vec4 b = bubbles[i];
      vec4 s = state[i];
      vec4 tn = tint[i];
      // points of a project bubble light up in colours close to the bubble's own
      if (kind != 2) wake = palAt(tn.w + (aSeed.y - 0.5) * 0.35);
      hov = s.x;
      float dim = s.z;
      // each point joins the bubble at its own moment, so the swarm condenses gradually
      float a = clamp(s.y * 1.6 - aSeed.w * 0.6, 0.0, 1.0);
      a = a * a * (3.0 - 2.0 * a);

      if (kind == 0) {
        vec2 home = b.xy + position.xy * b.z;
        // stipple: a point shows if its seed is under the local ink coverage
        float tone = 1.0 - position.z;
        float want = mix(0.03 + 0.97 * pow(smoothstep(0.18, 0.98, tone), 1.5), 1.0, hov);
        float vis = smoothstep(aSeed.x - 0.05, aSeed.x + 0.05, want);
        float sp = b.w * b.z;
        float w = 0.5 + aSeed.y * 0.9;
        float amp = mix(0.5 + sp * 0.45 * (0.6 + aSeed.y), 0.25, hov);
        vec2 orbit = vec2(cos(t * w + aSeed.z * 6.283), sin(t * w * 1.21 + aSeed.z * 6.283)) * amp;
        vec2 flow = vec2(sin(home.y * 0.021 + t * 0.55), cos(home.x * 0.019 - t * 0.47)) * 1.4 * (1.0 - hov);
        float g = (home.x + home.y * 0.6) / (view.x + view.y * 0.6) - gpos;
        vec2 gust = vec2(sin(aSeed.z * 19.0), cos(aSeed.z * 19.0)) * exp(-g * g * 90.0) * 7.0 * (1.0 - hov) * motion;
        float ang = aSeed.z * 6.283 + (1.0 - a) * 2.6;
        vec2 scatter = b.xy + vec2(cos(ang), sin(ang)) * b.z * (1.2 + aSeed.y * 1.8);
        p = mix(scatter, home + orbit + flow + gust, a);
        size = mix(sp * (0.42 + 0.28 * tone) + 0.45, sp * 1.18, hov);
        col = mix(ink, aColor, hov);
        alpha = vis * a * mix(1.0, 0.28, dim);
      } else {
        // a ring of points orbiting the bubble: its outline (1), or an empty bubble (2)
        float th = position.x + t * 0.04 * s.w;
        float rr = b.z + (kind == 1 ? 7.0 : 0.0) + position.y * 1.4 + sin(t * 0.8 + aSeed.z * 6.283) * 0.9;
        vec2 home = b.xy + vec2(cos(th), sin(th)) * rr;
        vec2 scatter = b.xy + vec2(cos(th + 1.6), sin(th + 1.6)) * rr * (1.6 + aSeed.y);
        p = mix(scatter, home, a);
        col = kind == 1 ? mix(line, tn.rgb, 0.3 + 0.7 * hov) : line;
        size = kind == 1 ? 1.5 + hov * 0.7 : 1.2 + aSeed.w * 0.8;
        alpha = a * mix(1.0, 0.3, dim);
      }
    }

    // the cursor parts the swarm; the points it pushes light up for a moment
    vec2 dm = p - mouse;
    float dist = length(dm);
    float f = exp(-(dist * dist) / 5200.0) * motion;
    float push = kind == 0 ? mix(20.0, 6.0, hov) : 20.0;
    p += dm / max(dist, 0.001) * f * push;
    col = mix(col, wake, f * (1.0 - hov) * 0.95);
    if (kind == 3) alpha = max(alpha * 0.85, f * intro);

    vSize = size * dpr;
    gl_PointSize = vSize;
    vCol = vec4(col, alpha);
    gl_Position = vec4(p.x / view.x * 2.0 - 1.0, 1.0 - p.y / view.y * 2.0, 0.0, 1.0);
  }
`;

const frag = /* glsl */ `
  varying vec4 vCol;
  varying float vSize;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float a = clamp((0.5 - d) * vSize + 0.5, 0.0, 1.0) * vCol.a;
    if (a < 0.01) discard;
    gl_FragColor = vec4(vCol.rgb, a);
  }
`;

function hash(n) { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); }

// Theme colours straight from the CSS variables, as sRGB (the shader writes them unconverted).
const probe = document.createElement("canvas").getContext("2d");
function cssVec(name) {
  probe.fillStyle = "#000";
  probe.fillStyle = getComputedStyle(document.documentElement).getPropertyValue(name).trim() || "#000";
  const hex = probe.fillStyle; // normalised to #rrggbb
  const n = parseInt(hex.slice(1), 16);
  return new THREE.Vector3(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

function loadImage(src) {
  return new Promise((resolve) => {
    if (!src) { resolve(null); return; }
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = asset(src);
  });
}

// Centre-square crop of the cover: colours, and a histogram-equalised darkness so every
// image spreads over the full range of point densities.
function imageTones(img) {
  const c = document.createElement("canvas");
  c.width = c.height = TONE;
  const g = c.getContext("2d", { willReadFrequently: true });
  g.fillStyle = "#808080"; g.fillRect(0, 0, TONE, TONE);
  if (img) {
    const s = Math.min(img.width, img.height);
    g.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, TONE, TONE);
  }
  const rgb = g.getImageData(0, 0, TONE, TONE).data;
  const n = TONE * TONE, lum = new Uint8Array(n), hist = new Uint32Array(256);
  for (let k = 0; k < n; k++) {
    const l = Math.round(0.299 * rgb[k * 4] + 0.587 * rgb[k * 4 + 1] + 0.114 * rgb[k * 4 + 2]);
    lum[k] = l; hist[l]++;
  }
  const cdf = new Float32Array(256);
  let acc = 0;
  for (let v = 0; v < 256; v++) { acc += hist[v]; cdf[v] = acc / n; }
  const dark = new Float32Array(n);
  for (let k = 0; k < n; k++) dark[k] = 1 - (0.75 * cdf[lum[k]] + 0.25 * (lum[k] / 255));
  return { rgb, dark };
}

// One point per entry: position (unit-disc xy + darkness, or angle + jitter for rings,
// or screen uv for dust), colour, four random seeds, and (bubble index, kind).
function buildGeometry(bubbles, W, H) {
  const pos = [], col = [], seed = [], info = [];
  const add = (x, y, z, r, g, b, bi, kind) => {
    pos.push(x, y, z); col.push(r, g, b);
    seed.push(Math.random(), Math.random(), Math.random(), Math.random());
    info.push(bi, kind);
  };
  const dust = Math.min(900, Math.round((W * H) / 2600));
  for (let i = 0; i < dust; i++) add(Math.random(), Math.random(), 0, 0, 0, 0, 0, 3);

  // spacing so the whole packing holds about 45k image points
  const area = bubbles.filter((b) => b.kind === 0).reduce((s, b) => s + Math.PI * b.rBase * b.rBase, 0);
  const spacing = Math.max(W < 640 ? 2.1 : 2.5, Math.sqrt(area / 45000));
  bubbles.forEach((b, bi) => {
    if (b.kind === 0) {
      const su = spacing / b.rBase;
      b.su = su;
      const { rgb, dark } = b.tones;
      for (let gy = -1 + su / 2; gy < 1; gy += su) {
        for (let gx = -1 + su / 2; gx < 1; gx += su) {
          const x = gx + (Math.random() - 0.5) * su * 0.9, y = gy + (Math.random() - 0.5) * su * 0.9;
          if (x * x + y * y > 0.975) continue;
          const ix = Math.min(TONE - 1, ((x + 1) / 2) * TONE | 0), iy = Math.min(TONE - 1, ((y + 1) / 2) * TONE | 0);
          const k = iy * TONE + ix;
          add(x, y, dark[k], rgb[k * 4] / 255, rgb[k * 4 + 1] / 255, rgb[k * 4 + 2] / 255, bi, 0);
        }
      }
      const n = Math.round((2 * Math.PI * b.rBase) / 4.2);
      for (let i = 0; i < n; i++) add((i / n) * Math.PI * 2 + Math.random() * 0.01, Math.random() * 2 - 1, 0, 0, 0, 0, bi, 1);
    } else {
      const n = Math.max(12, Math.round((2 * Math.PI * b.rBase) / 6.5));
      for (let i = 0; i < n; i++) add((i / n) * Math.PI * 2, Math.random() * 2 - 1, 0, 0, 0, 0, bi, 2);
    }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("aColor", new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute("aSeed", new THREE.Float32BufferAttribute(seed, 4));
  geo.setAttribute("aInfo", new THREE.Float32BufferAttribute(info, 2));
  return geo;
}

// site: data/site.json; index: the <ol> of project links that mirrors the bubbles.
export async function initHome(site, index) {
  const projects = site.projects.slice().sort((a, b) => (b.updated || "").localeCompare(a.updated || ""));
  const stage = document.querySelector(".home-stage");
  const canvas = document.getElementById("field");
  const labelsEl = document.querySelector(".labels");
  const card = document.querySelector(".hover-card");

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true, powerPreference: "high-performance" });
  } catch (e) {
    stage.classList.add("no-webgl");
    return;
  }
  renderer.setClearColor(0x000000, 0);
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const bU = Array.from({ length: MAX }, () => new THREE.Vector4());
  const sU = Array.from({ length: MAX }, () => new THREE.Vector4());
  const tU = Array.from({ length: MAX }, () => new THREE.Vector4());
  const mat = new THREE.ShaderMaterial({
    vertexShader: vert,
    fragmentShader: frag,
    uniforms: {
      bubbles: { value: bU }, state: { value: sU }, tint: { value: tU },
      pal: { value: RGB.map((c) => new THREE.Vector3(...c)) }, hue: { value: 0 },
      view: { value: new THREE.Vector2(1, 1) }, mouse: { value: new THREE.Vector2(-1e4, -1e4) },
      time: { value: 0 }, dpr: { value: 1 }, motion: { value: REDUCED ? 0 : 1 }, intro: { value: 0 },
      ink: { value: new THREE.Vector3() },
      line: { value: new THREE.Vector3() }, dust: { value: new THREE.Vector3() },
    },
    transparent: true, depthTest: false, depthWrite: false,
  });
  {
    const u = mat.uniforms;
    u.ink.value.copy(cssVec("--ink"));
    u.line.value.copy(cssVec("--line-2")); u.dust.value.copy(cssVec("--dot"));
  }

  // ---------- bubbles ----------
  const links = new Map([...(index ? index.querySelectorAll("a[data-slug]") : [])].map((a) => [a.dataset.slug, a]));
  const bubbles = projects.map((p, i) => {
    const label = document.createElement("div");
    label.className = "blabel";
    label.innerHTML = `<span class="d ${p.status === "ongoing" ? "" : "off"}"></span><span class="n">${String(i + 1).padStart(2, "0")}</span><span class="lt">${esc(p.short || p.title)}</span>`;
    labelsEl.appendChild(label);
    return { kind: 0, project: p, rank: i, label, link: links.get(p.slug), x: 0, y: 0, vx: 0, vy: 0, r: 0, rBase: 0,
      hover: 0, dim: 0, appear: 0, delay: 0.1 + i * 0.18, dir: i % 2 ? 1 : -1, phase: hash(i * 7.1) * 6.28, phase2: hash(i * 2.9) * 6.28 };
  });
  // a few empty rings fill out the packing
  for (let k = 0; k < 7; k++) {
    bubbles.push({ kind: 2, ring: k, x: 0, y: 0, vx: 0, vy: 0, r: 0, rBase: 0, hover: 0, dim: 0, appear: 0,
      delay: 0.7 + k * 0.09, dir: k % 2 ? 1 : -1, phase: hash((k + 30) * 7.1) * 6.28, phase2: hash((k + 30) * 2.9) * 6.28 });
  }

  // ---------- layout ----------
  let W = 1, H = 1, dpr = 1, region = { x: 0, y: 0, w: 1, h: 1, cx: 0, cy: 0 }, R0 = 1;
  function layout(initial) {
    W = stage.clientWidth; H = stage.clientHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr);
    renderer.setSize(W, H, false);
    mat.uniforms.dpr.value = dpr;
    mat.uniforms.view.value.set(W, H);

    // bubbles sit between the name at the top and the project index at the bottom
    const head = stage.querySelector(".home-head");
    const foot = stage.querySelector(".home-foot");
    const top = head ? head.offsetTop + head.offsetHeight + (W < 640 ? 14 : 22) : 200;
    const bottom = foot ? foot.offsetTop - (W < 640 ? 10 : 18) : H - 80;
    region = { x: 16, y: top, w: W - 32, h: Math.max(180, bottom - top) };
    region.cx = region.x + region.w / 2;
    region.cy = region.y + region.h / 2;

    // size by recency rank: each step back is about 22% smaller
    const short = Math.min(region.w, region.h);
    R0 = Math.min(short * 0.4, Math.sqrt((region.w * region.h * 0.42) / Math.PI / 2.0));
    for (const b of bubbles) {
      b.rBase = b.kind === 0 ? R0 * Math.pow(0.78, b.rank) : R0 * (0.13 + 0.13 * hash(b.ring * 3.3 + 1));
    }
    if (initial) {
      const ga = Math.PI * (3 - Math.sqrt(5));
      bubbles.slice().sort((a, b) => b.rBase - a.rBase).forEach((b, j) => {
        const rr = Math.sqrt(j + 0.4) * R0 * 0.55;
        b.x = region.cx + Math.cos(j * ga + 0.6) * rr * (region.w / region.h > 1 ? 1.5 : 0.8);
        b.y = region.cy + Math.sin(j * ga + 0.6) * rr * 0.8;
        b.r = b.rBase;
      });
    }
    mat.uniforms.motion.value = REDUCED ? 0 : 1;
  }

  // ---------- interaction ----------
  const mouse = { x: -1e4, y: -1e4 };
  let pointerHover = null, listHover = null, hovered = null;
  function pick(x, y) {
    for (const b of bubbles) {
      if (b.kind !== 0 || b.appear < 0.5) continue;
      if ((x - b.x) ** 2 + (y - b.y) ** 2 < b.r * b.r) return b;
    }
    return null;
  }
  function setHover() {
    const b = listHover || pointerHover;
    if (b === hovered) return;
    hovered = b;
    canvas.style.cursor = pointerHover ? "pointer" : "default";
    for (const x of bubbles) if (x.link) x.link.classList.toggle("on", x === b);
    if (!card) return;
    if (b) {
      const p = b.project;
      // colour first, so the new status dot is born in the project's colour
      card.style.setProperty("--pc", css(paletteAt(projectHue(b.rank))));
      card.querySelector(".meta").innerHTML = `<span>${esc(p.theme || "")}</span><span class="status ${p.status === "ongoing" ? "ongoing" : ""}">${esc(statusLabel(p))}</span>`;
      card.querySelector("h3").textContent = p.title;
      card.querySelector("p").textContent = p.tagline || "";
    }
    card.classList.toggle("on", !!b);
  }
  const local = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  window.addEventListener("pointermove", (e) => {
    [mouse.x, mouse.y] = local(e);
    pointerHover = e.target === canvas && e.pointerType === "mouse" ? pick(mouse.x, mouse.y) : null;
    setHover();
  }, { passive: true });
  document.documentElement.addEventListener("pointerleave", () => { mouse.x = mouse.y = -1e4; pointerHover = null; setHover(); });
  canvas.addEventListener("click", (e) => {
    const b = pick(...local(e));
    if (b) window.location.href = projectUrl(b.project);
  });
  for (const b of bubbles) {
    if (!b.link) continue;
    b.link.addEventListener("mouseenter", () => { listHover = b; setHover(); });
    b.link.addEventListener("mouseleave", () => { listHover = null; setHover(); });
    b.link.addEventListener("focus", () => { listHover = b; setHover(); });
    b.link.addEventListener("blur", () => { listHover = null; setHover(); });
  }

  // ---------- simulation ----------
  function step(dt, t) {
    const k = dt * 60;
    const drift = REDUCED ? 0 : 0.03;
    const aspect = region.w / region.h;
    for (const b of bubbles) {
      if (b.kind === 0) b.hover += ((b === hovered ? 1 : 0) - b.hover) * Math.min(1, dt * 6);
      b.dim += ((hovered && b !== hovered ? 1 : 0) - b.dim) * Math.min(1, dt * 5);
      const target = b.rBase * (1 + 0.07 * b.hover - 0.04 * b.dim);
      b.r += (target - b.r) * Math.min(1, dt * 6);
      const g = b.kind === 2 ? 0.6 : 1;
      b.vx += (region.cx - b.x) * (0.0012 / Math.max(1, aspect * 0.7)) * g * k;
      b.vy += (region.cy - b.y) * 0.0018 * g * k;
      b.vx += Math.sin(t * 0.27 + b.phase) * drift * k;
      b.vy += Math.cos(t * 0.21 + b.phase2) * drift * k;
    }
    for (const b of bubbles) {
      b.vx *= Math.pow(0.9, k); b.vy *= Math.pow(0.9, k);
      b.x += b.vx * k; b.y += b.vy * k;
    }
    const gap = 16;
    for (let it = 0; it < 3; it++) {
      for (let a = 0; a < bubbles.length; a++) {
        const A = bubbles[a];
        for (let c = a + 1; c < bubbles.length; c++) {
          const B = bubbles[c];
          const dx = B.x - A.x, dy = B.y - A.y;
          const min = A.r + B.r + gap;
          const d2 = dx * dx + dy * dy;
          if (d2 >= min * min) continue;
          const d = Math.sqrt(d2) || 0.01, over = (min - d) / d;
          const mA = A.kind === 2 ? 1 : 3, mB = B.kind === 2 ? 1 : 3;
          const wA = mB / (mA + mB), wB = mA / (mA + mB);
          A.x -= dx * over * wA * 0.5; A.y -= dy * over * wA * 0.5;
          B.x += dx * over * wB * 0.5; B.y += dy * over * wB * 0.5;
        }
      }
    }
    for (const b of bubbles) {
      const l = region.x + b.r, r = region.x + region.w - b.r, tp = region.y + b.r, bt = region.y + region.h - b.r;
      if (b.x < l) b.vx += (l - b.x) * 0.03; if (b.x > r) b.vx -= (b.x - r) * 0.03;
      if (b.y < tp) b.vy += (tp - b.y) * 0.03; if (b.y > bt) b.vy -= (b.y - bt) * 0.03;
      // project bubbles never leave the screen sideways; empty rings may drift off the edge
      if (b.kind === 0 && r > l) b.x = Math.min(r, Math.max(l, b.x));
    }
  }

  let frameNo = 0;
  function draw(t) {
    const now = clock();
    // label, index and hover-card colours only need refreshing a few times a second
    const recolour = frameNo++ % 6 === 0;
    bubbles.forEach((b, n) => {
      if (n >= MAX) return;
      if (b.kind === 0) {
        const u = projectHue(b.rank, now), c = paletteAt(u);
        tU[n].set(c[0], c[1], c[2], u);
        if (recolour) {
          const col = css(c);
          b.label.style.setProperty("--pc", col);
          if (b === hovered && card) card.style.setProperty("--pc", col);
        }
      }
      b.appear = Math.min(1, Math.max(0, (t - b.delay) / 1.7));
      bU[n].set(b.x, b.y, b.r, b.su || 0);
      sU[n].set(b.hover, b.appear, b.dim, b.dir);
      if (b.label) {
        // chip sits on the lower edge of its bubble
        b.label.style.transform = `translate(${b.x}px, ${b.y + b.r * 0.66}px) translate(-50%, -50%)`;
        b.label.style.opacity = String(Math.max(0, b.appear * 2 - 1) * (1 - b.dim) * (b.r > (W < 640 ? 22 : 44) || b.hover > 0.5 ? 1 : 0));
      }
    });
    const u = mat.uniforms;
    u.time.value = t;
    u.hue.value = sweepHue(now);
    u.intro.value = Math.min(1, t / 1.5);
    u.mouse.value.set(mouse.x, mouse.y);
    renderer.render(scene, camera);
  }

  // load the covers, then build the point cloud
  layout(true);
  const imgs = await Promise.all(projects.map((p) => loadImage(p.cover)));
  bubbles.forEach((b) => { if (b.kind === 0) b.tones = imageTones(imgs[b.rank]); });
  let builtR0 = R0;
  const points = new THREE.Points(buildGeometry(bubbles, W, H), mat);
  points.frustumCulled = false;
  scene.add(points);
  stage.classList.add("live");

  for (let i = 0; i < 240; i++) step(1 / 60, i / 60);
  let last = performance.now(), t0 = last, running = true;
  function frame(now) {
    if (!running) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const t = REDUCED ? 99 : (now - t0) / 1000;
    step(dt, t);
    draw(t);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // after a big resize, rebuild the cloud so the points keep the same density
  let rebuild = 0;
  new ResizeObserver(() => {
    layout(false);
    clearTimeout(rebuild);
    rebuild = setTimeout(() => {
      if (Math.abs(R0 / builtR0 - 1) < 0.3) return;
      builtR0 = R0;
      const old = points.geometry;
      points.geometry = buildGeometry(bubbles, W, H);
      old.dispose();
    }, 300);
  }).observe(stage);
  new IntersectionObserver(([e]) => {
    const was = running;
    running = e.isIntersecting;
    if (running && !was) { last = performance.now(); requestAnimationFrame(frame); }
  }).observe(stage);
}
