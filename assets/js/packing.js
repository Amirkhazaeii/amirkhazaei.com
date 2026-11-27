// Home page: a floating circle packing, drawn by one Three.js shader in a Nothing-style
// halftone. Every bubble shows its image as a grid of dots (dot size = darkness); hovering
// a bubble fades in the real image. The most recently active project is the biggest bubble,
// and each older one is a step smaller. There is also a bubble for About. Behind everything
// is a fine dot grid that swells and turns red around the cursor.
import * as THREE from "three";
import { loadSite, projectUrl, asset, esc, statusLabel, BASE } from "./data.js";

const MAX = 24;                 // bubbles the shader can draw; must match the arrays below
const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;

const frag = /* glsl */ `
  precision highp float;
  uniform vec4 bubbles[${MAX}];   // x, y (device px, origin bottom-left), radius, atlas tile
  uniform vec4 state[${MAX}];     // hover, appear, dim, kind (0 project, 1 about, 2 ring)
  uniform int count;
  uniform sampler2D atlas;
  uniform sampler2D tones;        // same layout, equalised greyscale for the halftone
  uniform vec2 grid;
  uniform vec2 mouse;
  uniform float dpr;
  uniform float pitch;            // halftone dot spacing (device px)
  uniform vec3 bg, ink, line, red;
  uniform float dark;             // 1 in dark theme
  uniform float time;

  vec2 tileUv(float t, vec2 uv) {
    uv = clamp(uv, 0.002, 0.998);
    float c = mod(t, grid.x), r = floor(t / grid.x);
    return vec2((c + uv.x) / grid.x, 1.0 - (r + 1.0 - uv.y) / grid.y);
  }
  vec3 tile(float t, vec2 uv) { return texture2D(atlas, tileUv(t, uv)).rgb; }
  float toneAt(float t, vec2 uv) { return texture2D(tones, tileUv(t, uv)).r; }

  void main() {
    vec2 x = gl_FragCoord.xy;
    vec2 cell = floor(x / pitch);
    vec2 cc = (cell + 0.5) * pitch;           // centre of this pixel's halftone cell
    vec3 col = bg;

    // background dot grid, swelling and reddening near the cursor
    float md = length(cc - mouse) / (150.0 * dpr);
    float near = exp(-md * md * 2.0);
    float rb = (0.55 + 1.6 * near) * dpr;
    float bdot = 1.0 - smoothstep(rb - 0.6 * dpr, rb + 0.6 * dpr, length(x - cc));
    col = mix(col, mix(line, red, near * 0.85), bdot);

    for (int i = 0; i < ${MAX}; i++) {
      if (i >= count) break;
      vec4 b = bubbles[i];
      vec4 s = state[i];
      float d = length(x - b.xy);
      float edge = 1.0 * dpr;
      if (d > b.z + edge * 2.0) continue;
      float inside = 1.0 - smoothstep(b.z - edge, b.z + edge, d);
      float ring = (1.0 - smoothstep(0.5 * dpr, 1.4 * dpr, abs(d - b.z)));
      float hover = s.x, appear = s.y, dimv = s.z, kind = s.w;

      if (kind > 1.5) {
        // empty ring: a dotted outline only
        float ang = atan(x.y - b.y, x.x - b.x);
        float dash = step(0.5, fract(ang * b.z / (6.2832 * 3.0 * dpr)));
        col = mix(col, line, ring * dash * appear);
        continue;
      }

      // halftone: sample the image at this cell's centre, dot radius from its darkness
      vec2 uvc = (cc - b.xy) / (2.0 * b.z) + 0.5;
      float lum = toneAt(b.w, uvc);
      // photos light up where bright in dark mode; the About monogram always draws its letters
      float tone = (dark > 0.5 && kind < 0.5) ? lum : 1.0 - lum;
      tone = clamp((tone - 0.08) * 1.15, 0.0, 1.0);
      float rr = pitch * 0.5 * sqrt(tone) * 1.08;
      float cellInside = step(length(cc - b.xy), b.z - pitch * 0.4);
      float hdot = (1.0 - smoothstep(rr - 0.7 * dpr, rr + 0.7 * dpr, length(x - cc))) * cellInside;
      vec3 ht = mix(bg, ink, hdot);

      // the real image, revealed on hover
      vec2 uvp = (x - b.xy) / (2.0 * b.z) * (1.0 - 0.05 * hover) + 0.5;
      vec3 photo = tile(b.w, uvp);
      vec3 inner = mix(ht, photo, smoothstep(0.0, 1.0, hover));
      inner = mix(inner, bg, dimv * 0.75);

      col = mix(col, inner, inside * appear);
      // outline: ink, turning red when hovered
      col = mix(col, mix(line, red, hover), ring * appear * (0.6 + 0.4 * hover));
    }
    gl_FragColor = vec4(col, 1.0);
  }
`;

function hash(n) { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); }
const cssColor = (name) => new THREE.Color(getComputedStyle(document.documentElement).getPropertyValue(name).trim());

// The About bubble shows a dot-matrix monogram, drawn to a canvas.
function monogram(size, text) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d");
  g.fillStyle = "#ffffff"; g.fillRect(0, 0, size, size);
  g.fillStyle = "#000000";
  g.font = `700 ${size * 0.38}px "Roboto Mono", monospace`;
  g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText(text, size / 2, size * 0.52);
  return c;
}

function buildAtlas(items, onLoad) {
  const n = Math.max(1, items.length);
  const cols = Math.ceil(Math.sqrt(n)), rows = Math.ceil(n / cols);
  const T = Math.min(1024, Math.floor(4096 / Math.max(cols, rows)));
  const canvas = document.createElement("canvas");
  canvas.width = cols * T; canvas.height = rows * T;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#808080"; ctx.fillRect(0, 0, canvas.width, canvas.height);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  const toneCanvas = document.createElement("canvas");
  toneCanvas.width = canvas.width; toneCanvas.height = canvas.height;
  const tctx = toneCanvas.getContext("2d", { willReadFrequently: true });
  const tones = new THREE.CanvasTexture(toneCanvas);
  tones.minFilter = THREE.LinearMipmapLinearFilter;
  const put = (img, i) => {
    const s = Math.min(img.width, img.height);
    const x0 = (i % cols) * T, y0 = Math.floor(i / cols) * T;
    ctx.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, x0, y0, T, T);
    // histogram-equalised luminance, so every image spreads over the full range of dot sizes
    const px = ctx.getImageData(x0, y0, T, T);
    const d = px.data, n = T * T, hist = new Uint32Array(256), lum = new Uint8Array(n);
    for (let k = 0; k < n; k++) {
      const l = Math.round(0.299 * d[k * 4] + 0.587 * d[k * 4 + 1] + 0.114 * d[k * 4 + 2]);
      lum[k] = l; hist[l]++;
    }
    const cdf = new Float32Array(256);
    let acc = 0;
    for (let v = 0; v < 256; v++) { acc += hist[v]; cdf[v] = acc / n; }
    for (let k = 0; k < n; k++) {
      // blend equalised and original tone so highlights keep some of their shape
      const e = 255 * (0.75 * cdf[lum[k]] + 0.25 * (lum[k] / 255));
      d[k * 4] = d[k * 4 + 1] = d[k * 4 + 2] = e; d[k * 4 + 3] = 255;
    }
    tctx.putImageData(px, x0, y0);
    tex.needsUpdate = true; tones.needsUpdate = true;
    onLoad(i);
  };
  items.forEach((it, i) => {
    if (it.canvas) { put(it.canvas, i); return; }
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => put(img, i);
    img.src = asset(it.src);
  });
  return { tex, tones, cols, rows };
}

export async function initHome() {
  const site = await loadSite();
  // most recent first; that order sets the sizes
  const projects = site.projects.slice().sort((a, b) => (b.updated || "").localeCompare(a.updated || ""));
  const stage = document.querySelector(".home-stage");
  const canvas = document.getElementById("field");
  const labelsEl = document.querySelector(".labels");
  const card = document.querySelector(".hover-card");

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
  } catch (e) {
    stage.classList.add("no-webgl");
    return;
  }
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  if (document.fonts) await document.fonts.ready;
  const items = [
    ...projects.map((p, i) => ({ kind: 0, project: p, src: p.cover, rank: i })),
    { kind: 1, about: true, canvas: monogram(1024, "AK"), rank: projects.length },
  ];
  const loaded = new Set();
  const atlas = buildAtlas(items, (i) => loaded.add(i));

  const bU = Array.from({ length: MAX }, () => new THREE.Vector4());
  const sU = Array.from({ length: MAX }, () => new THREE.Vector4());
  const mat = new THREE.ShaderMaterial({
    vertexShader: `void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: frag,
    uniforms: {
      bubbles: { value: bU }, state: { value: sU }, count: { value: 0 },
      atlas: { value: atlas.tex }, tones: { value: atlas.tones }, grid: { value: new THREE.Vector2(atlas.cols, atlas.rows) },
      mouse: { value: new THREE.Vector2(-1e4, -1e4) }, dpr: { value: 1 }, pitch: { value: 7 },
      bg: { value: new THREE.Color() }, ink: { value: new THREE.Color() }, line: { value: new THREE.Color() },
      red: { value: new THREE.Color() }, dark: { value: 0 }, time: { value: 0 },
    },
    depthTest: false, depthWrite: false,
  });
  const readTheme = () => {
    const u = mat.uniforms;
    u.bg.value.copy(cssColor("--bg")); u.ink.value.copy(cssColor("--ink"));
    u.line.value.copy(cssColor("--line-2")); u.red.value.copy(cssColor("--red"));
    u.dark.value = document.documentElement.dataset.theme === "dark" ? 1 : 0;
  };
  readTheme();
  document.addEventListener("themechange", readTheme);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  quad.frustumCulled = false;
  scene.add(quad);

  // ---------- bubbles ----------
  const bubbles = items.map((it, i) => {
    const label = document.createElement("div");
    label.className = "blabel";
    const n = String(i + 1).padStart(2, "0");
    if (it.project) {
      label.innerHTML = `<span class="d ${it.project.status === "ongoing" ? "" : "off"}"></span><span class="n">${n}</span><span>${esc(it.project.short || it.project.title)}</span>`;
    } else {
      label.innerHTML = `<span class="d off"></span><span class="n">${n}</span><span>About</span>`;
    }
    labelsEl.appendChild(label);
    return { ...it, tile: i, label, x: 0, y: 0, vx: 0, vy: 0, r: 0, rBase: 0, hover: 0, dim: 0, appear: 0,
      delay: 0.15 + i * 0.12, phase: hash(i * 7.1) * 6.28, phase2: hash(i * 2.9) * 6.28 };
  });
  // a few empty dotted rings fill out the packing
  for (let k = 0; k < 7; k++) {
    bubbles.push({ kind: 2, x: 0, y: 0, vx: 0, vy: 0, r: 0, rBase: 0, hover: 0, dim: 0, appear: 0,
      delay: 0.9 + k * 0.08, phase: hash((k + 30) * 7.1) * 6.28, phase2: hash((k + 30) * 2.9) * 6.28, ring: k });
  }

  // ---------- layout ----------
  let W = 1, H = 1, dpr = 1, region = { x: 0, y: 0, w: 1, h: 1, cx: 0, cy: 0 };
  function layout(initial) {
    W = stage.clientWidth; H = stage.clientHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr);
    renderer.setSize(W, H, false);
    mat.uniforms.dpr.value = dpr;
    mat.uniforms.pitch.value = Math.round((W < 700 ? 5 : 6.5) * dpr);

    // bubbles keep clear of the intro text at the bottom
    const intro = stage.querySelector(".home-intro .wrap");
    const bottom = (intro ? intro.offsetHeight : 160) + 50;
    region = { x: 24, y: 84, w: W - 48, h: Math.max(240, H - 84 - bottom) };
    region.cx = region.x + region.w / 2;
    region.cy = region.y + region.h / 2;

    // size by recency rank: each step back is ~22% smaller; About sits between
    const short = Math.min(region.w, region.h);
    const R0 = Math.min(short * 0.36, Math.sqrt((region.w * region.h * 0.42) / Math.PI / 2.2));
    for (const b of bubbles) {
      if (b.kind === 0) b.rBase = R0 * Math.pow(0.78, b.rank);
      else if (b.kind === 1) b.rBase = R0 * 0.5;
      else b.rBase = R0 * (0.16 + 0.14 * hash(b.ring * 3.3 + 1));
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
  }

  // ---------- interaction ----------
  const mouse = { x: -1e4, y: -1e4, inside: false };
  let hovered = null, filter = "all";
  const clickable = (b) => b.kind === 0 || b.kind === 1;
  function pick(x, y) {
    for (const b of bubbles) {
      if (!clickable(b) || b.dim > 0.5 || b.appear < 0.5) continue;
      if ((x - b.x) ** 2 + (y - b.y) ** 2 < b.r * b.r) return b;
    }
    return null;
  }
  function setHover(b) {
    if (b === hovered) return;
    hovered = b;
    canvas.style.cursor = b ? "pointer" : "default";
    if (!card) return;
    if (b) {
      if (b.project) {
        const p = b.project;
        card.querySelector(".meta").innerHTML = `<span>${esc(p.theme || "")}</span><span class="status ${p.status === "ongoing" ? "ongoing" : ""}">${esc(statusLabel(p))}</span>`;
        card.querySelector("h3").textContent = p.title;
        card.querySelector("p").textContent = p.tagline || "";
      } else {
        card.querySelector(".meta").innerHTML = `<span>About</span><span>Texas A&amp;M</span>`;
        card.querySelector("h3").textContent = site.profile.name;
        card.querySelector("p").textContent = `${site.profile.program || ""}. ${(site.profile.focus || []).join(" · ")}.`;
      }
    }
    card.classList.toggle("on", !!b);
  }
  const local = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  canvas.addEventListener("pointermove", (e) => {
    [mouse.x, mouse.y] = local(e); mouse.inside = true;
    if (e.pointerType === "mouse") setHover(pick(mouse.x, mouse.y));
  });
  canvas.addEventListener("pointerleave", () => { mouse.inside = false; mouse.x = mouse.y = -1e4; setHover(null); });
  canvas.addEventListener("click", (e) => {
    const b = pick(...local(e));
    if (!b) return;
    window.location.href = b.project ? projectUrl(b.project) : BASE + "about.html";
  });

  const filtersEl = document.querySelector(".filters");
  if (filtersEl) {
    const themes = [...new Set(projects.map((p) => p.theme).filter(Boolean))];
    filtersEl.innerHTML = ["All", ...themes]
      .map((t, i) => `<button class="chip" type="button" aria-pressed="${i === 0}" data-theme="${esc(i === 0 ? "all" : t)}">${esc(t)}</button>`)
      .join("");
    filtersEl.addEventListener("click", (e) => {
      const c = e.target.closest(".chip");
      if (!c) return;
      filter = c.dataset.theme;
      filtersEl.querySelectorAll(".chip").forEach((x) => x.setAttribute("aria-pressed", String(x === c)));
    });
  }

  // ---------- simulation ----------
  function step(dt, t) {
    const k = dt * 60;
    const drift = REDUCED ? 0 : 0.03;
    const aspect = region.w / region.h;
    for (const b of bubbles) {
      if (b.kind !== 2) {
        b.hover += ((b === hovered ? 1 : 0) - b.hover) * Math.min(1, dt * 7);
        const dimT = b.project && filter !== "all" && b.project.theme !== filter ? 1 : 0;
        b.dim += (dimT - b.dim) * Math.min(1, dt * 6);
      }
      const target = b.rBase * (1 + 0.08 * b.hover - 0.1 * b.dim) * (b.kind === 2 && hovered ? 0.9 : 1);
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
    const gap = 10;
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
    }
  }

  const ease = (v) => 1 - Math.pow(1 - v, 3);
  function draw(t) {
    let n = 0;
    for (const b of bubbles) {
      if (n >= MAX) break;
      const ready = t > b.delay && (b.kind === 2 || loaded.has(b.tile));
      b.appear += ((ready ? 1 : 0) - b.appear) * 0.06;
      const a = ease(b.appear);
      bU[n].set(b.x * dpr, (H - b.y) * dpr, b.r * dpr * (0.7 + 0.3 * a), b.tile || 0);
      sU[n].set(b.hover, a, b.dim, b.kind);
      n++;
      if (b.label) {
        // chip sits on the lower edge of its bubble
        b.label.style.transform = `translate(${b.x}px, ${b.y + b.r * 0.62}px) translate(-50%, -50%)`;
        b.label.style.opacity = String(a * (1 - b.dim * 0.8) * (b.r > 46 || b.hover > 0.5 ? 1 : 0));
      }
    }
    mat.uniforms.count.value = n;
    mat.uniforms.time.value = t;
    mat.uniforms.mouse.value.set(mouse.x * dpr, (H - mouse.y) * dpr);
    renderer.render(scene, camera);
  }

  layout(true);
  for (let i = 0; i < 240; i++) step(1 / 60, i / 60);
  let last = performance.now(), t0 = last, running = true;
  function frame(now) {
    if (!running) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const t = (now - t0) / 1000;
    step(dt, t);
    draw(t);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  new ResizeObserver(() => layout(false)).observe(stage);
  new IntersectionObserver(([e]) => {
    const was = running;
    running = e.isIntersecting;
    if (running && !was) { last = performance.now(); requestAnimationFrame(frame); }
  }).observe(stage);
}
