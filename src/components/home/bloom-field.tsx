"use client";

import { useEffect, useRef } from "react";

import {
  createHalftone,
  NOISE,
  readColor,
  type Rgb,
} from "@/components/halftone-gl";
import { motionStill } from "@/lib/motion";
import { cn } from "@/lib/utils";

// The Clairo mark as a flower. The logo sits low on the left, half hidden
// by the edge of the picture, and rings of long round-tipped petals unfold
// out of it and sweep up and across. Behind it, in a different
// ink, a heart monitor sweeps across living tissue and each beat sends a
// ripple out. It is all printed like a cross stitch: each cell of the grid
// gets a dot, a plus, a cross or a solid square depending on how much ink it
// needs, though the flower never takes the solid square.
//
// On a first visit the flower grows and opens over a few seconds. After that
// it breathes, leans a little toward the pointer, and folds back down as you
// scroll past it.

// How long the opening takes, in seconds, and how far apart the three rings
// start: the logo opens first and the petals unfold out of it after.
const OPEN_TIME = 3;
const RING_DELAY = 0.4;

// How far the flower folds back when the picture scrolls out of view.
const SCROLL_CLOSE = 0.62;

// Monitor seconds between heartbeats.
const BEAT = 1.05;

const FIELD = `
precision highp float;
uniform vec2 u_size;
uniform float u_cell;
uniform float u_time;
uniform vec3 u_open;
uniform vec2 u_tilt;
uniform vec3 u_beat;
uniform float u_cut;
${NOISE}

// How much of this spot the flower covers, and how close it is to the
// flower's edge. The monitor behind is hidden under the first and kept back
// by the second, so a thin margin of paper runs round the flower.
float g_cover = 0.0;
float g_near = 0.0;

float fbm(vec2 p) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    s += a * snoise(p);
    p = p * 2.03 + vec2(11.3, 7.1);
    a *= 0.5;
  }
  return s;
}

float bump(float x, float m, float w) {
  float d = (x - m) / w;
  return exp(-0.5 * d * d);
}

// One heartbeat on a monitor trace, over one beat width.
float ecg(float x) {
  return 0.12 * bump(x, 0.12, 0.03)
       - 0.14 * bump(x, 0.225, 0.012)
       + 1.00 * bump(x, 0.25, 0.016)
       - 0.28 * bump(x, 0.278, 0.013)
       + 0.26 * bump(x, 0.47, 0.05);
}

// The heart monitor from the old home page, filling the whole picture: soft
// tissue that drifts, a trace that sweeps left to right and fades behind
// itself, a bright tip, and a ripple from every spike.
float monitor(vec2 px, float W, float H) {
  float t = u_time * 0.5 + 9.0;
  vec2 p = px / H * 0.9;
  vec2 q = vec2(
    fbm(p * 0.8 + vec2(0.0, t * 0.05)),
    fbm(p * 0.8 + vec2(5.2, 1.3) - vec2(0.0, t * 0.04))
  );
  float v = smoothstep(0.28, 0.78, fbm(p + q - vec2(t * 0.06, 0.0)) * 0.5 + 0.5);
  float base = 0.68 * v * (0.6 + 0.4 * smoothstep(H, 0.0, px.y));

  float B = u_beat.x;
  float speed = u_beat.y;
  float L = u_beat.z;
  float baseline = H * 0.42;
  float amp = H * 0.36;

  float head = mod(t * speed, L);
  float behind = mod(head - px.x, L);
  float trail = exp(-behind / (W * 0.6)) * (1.0 - smoothstep(L - B * 0.7, L - B * 0.35, behind));

  float ph = px.x / B;
  float h = 0.003;
  float slope = (ecg(fract(ph + h)) - ecg(fract(ph - h))) / (2.0 * h * B) * amp;
  float gap = abs(px.y - (baseline + amp * ecg(fract(ph)))) / sqrt(1.0 + slope * slope);
  gap = max(gap, max(px.y - baseline - amp * 1.02, baseline - amp * 0.3 - px.y));
  float line = (1.0 - smoothstep(u_cell * 0.45, u_cell * 1.3, gap)) * trail;
  float halo = (1.0 - smoothstep(u_cell * 1.2, u_cell * 4.5, gap)) * trail;
  base *= 1.0 - 0.8 * halo;

  vec2 tip = vec2(head, baseline + amp * ecg(fract(head / B)));
  float glow = exp(-dot(px - tip, px - tip) / (2.0 * pow(u_cell * 1.8, 2.0)));

  float k = floor((head - 0.25 * B) / B);
  float ripple = 0.0;
  float pulse = 0.0;
  for (int j = 0; j < 2; j++) {
    float spike = (k - float(j) + 0.25) * B;
    float since = mod(head - spike, L) / speed;
    vec2 origin = vec2(mod(spike, L), baseline + amp);
    float ring = (length(px - origin) - since * H * 1.05) / (H * 0.1);
    ripple += exp(-ring * ring) * exp(-since * 1.4);
    if (j == 0) pulse = exp(-since * 5.0);
  }
  base *= 1.0 + 0.14 * pulse;

  return clamp(max(base + 0.3 * ripple + 0.8 * glow, line), 0.0, 1.0);
}

float boxDist(vec2 p, vec2 b) {
  vec2 q = abs(p) - b;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
}

// A steady random number from 0 to 1 for each petal, so every petal is a
// little different but stays the same from frame to frame.
float hash(float n) {
  return fract(sin(n * 12.9898) * 43758.5453);
}

float roundBox(vec2 p, float side, float r) {
  return boxDist(p, vec2(side - r)) - r;
}

// One petal growing from the origin at an angle from straight up: slim at
// the root, fullest a little past halfway, and closing in a soft round tip
// rather than a point. x is how much of this spot it covers, y how much ink
// it wants there, and z how far the spot is from its edge, which the next
// petal uses to cast a shadow.
vec3 petal(vec2 p, float theta, float len, float wide, float seed, float tip, float root) {
  vec2 d = vec2(sin(theta), cos(theta));
  vec2 n = vec2(d.y, -d.x);
  float y = dot(p, d);
  float t = clamp(y / len, 0.0, 1.0);
  // Every petal curls the same way round by the same amount, so together
  // they sweep like a gentle spiral instead of standing stiffly like a star.
  float x = dot(p, n) - 0.1 * len * t * t;
  // The sides meet the tip square on, which rounds it off like a spoon.
  // 1.486 scales the widest point to 1.
  float w = wide * len * 1.486 * pow(t, 0.55) * sqrt(max(0.0, 1.0 - t * t * t));
  // The distance is measured square to the outline, tip included, so the
  // clear line cut round each petal is the same width all the way.
  float a = wide * len * 1.486;
  float u = max(y / len, 0.001);
  float rise = pow(u, 0.1);
  vec2 slope = vec2(2.0 * x / (a * a), (4.1 * rise * u * u * u - 1.1 * rise) / len);
  float side = x * x / (a * a) - rise * u * (1.0 - u * u * u);
  float edge = max(side / max(length(slope), 1e-5), -y);
  float aa = u_cell * 0.9;
  float cover = 1.0 - smoothstep(-aa, aa, edge);
  float across = clamp(abs(x) / max(w, 1.0), 0.0, 1.0);
  // Fine veins fan out along the petal from its root, with a soft crease
  // down the middle, and the petal lightens toward its tip and its edges
  // the way light comes through a thin petal.
  float veins = 0.5 + 0.5 * sin(x / max(w, 1.0) * 11.0 + snoise(vec2(t * 3.0, seed)) * 1.5);
  float ink = mix(root, tip, pow(t, 0.8));
  ink += 0.28 * smoothstep(0.8, 1.0, across);
  ink += 0.12 * (1.0 - smoothstep(0.0, 0.06, across)) * (1.0 - t * 0.8);
  ink += 0.05 * smoothstep(0.6, 1.0, veins) * (1.0 - across) * (1.0 - t);
  ink -= 0.06 * smoothstep(0.3, 0.7, across) * (1.0 - smoothstep(0.7, 0.95, across)) * t;
  return vec3(cover, ink, edge);
}

// Lays a petal over what is already drawn, darkening the petal underneath
// just outside its edge as if it cast a shadow. On the light
// page u_cut leaves a thin line of bare paper between the two, so each petal
// reads as its own shape.
float lay(float f, vec3 pc, float reach) {
  float shade = (1.0 - smoothstep(0.0, reach, pc.z)) * (1.0 - pc.x) * step(0.02, f);
  f += 0.22 * shade;
  f *= mix(1.0, smoothstep(u_cell, u_cell * 2.0, pc.z), u_cut);
  g_cover = max(g_cover, pc.x);
  g_near = max(g_near, 1.0 - smoothstep(reach * 0.25, reach * 0.9, pc.z));
  return mix(f, pc.y, pc.x);
}

void main() {
  vec2 px = gl_FragCoord.xy * u_cell;
  float W = u_size.x;
  float H = u_size.y;
  float S = min(H, W * 0.6);
  float t = u_time;
  float back = u_open.x;
  float mid = u_open.y;
  float front = u_open.z;

  // The heart of the flower sits low on the left, half below the edge of the
  // picture, and the petals fan up and out across it. On a narrow picture
  // it moves in toward the middle so the fan still fits.
  vec2 center = vec2(W * mix(0.36, 0.3, smoothstep(500.0, 1000.0, W)), H * 0.05);
  float f = 0.0;

  // Four even rings of petals round the heart, from long pale ones at the
  // back, which run off the top of the picture, to short dark ones cupped
  // round the logo. The petals in each ring are evenly spaced, and each ring
  // sits half a step round from the one behind it, so every petal shows in
  // the gap between two others, the way a dahlia's do. Lengths step down
  // evenly ring by ring. Petals reaching sideways are a little longer, so
  // the flower spreads along the wide picture, and the right side is kept
  // shorter to leave room for the monitor. Only a trace of variation is
  // left so it doesn't look machine-made.
  //
  // Each petal unfolds a moment after the one before it, sweeping from the
  // left across to the right, and widens and unwinds into place as it grows.
  // Each lies on the one before it, starting straight down, where the
  // picture's edge hides the one place the order has to break.
  for (int k = 0; k < 4; k++) {
    float fk = float(k);
    float n = k < 3 ? 14.0 : 10.0;
    float reach = k == 0 ? 1.08 : (k == 1 ? 0.76 : (k == 2 ? 0.5 : 0.3));
    float wide = k == 0 ? 0.15 : (k == 1 ? 0.16 : (k == 2 ? 0.17 : 0.2));
    float tip = 0.12 + 0.08 * fk;
    float root = 0.5 + 0.1 * fk;
    float open = k < 2 ? back : mid;
    float gap = 6.2831853 / n;
    float shift = mod(fk, 2.0) * 0.5;
    vec2 pk = px - center + u_tilt * (6.0 - fk * 6.0);
    for (int i = 0; i < 14; i++) {
      float fi = float(i);
      if (fi >= n) break;
      float seed = fi * 3.7 + fk * 31.0;
      float grow = smoothstep(fi * 0.4 / n, fi * 0.4 / n + 0.6, open);
      float theta = 3.1415927 + (fi + shift + 0.12 * (hash(seed) - 0.5)) * gap;
      theta += 0.5 * (1.0 - grow) + 0.015 * sin(t * 0.6 + fi * 1.7 + fk);
      float side = sin(theta);
      float len = S * reach * mix(0.01, 1.0, grow);
      len *= (1.0 + 0.45 * abs(side)) * (1.0 - 0.2 * max(0.0, side));
      len *= 0.96 + 0.08 * hash(seed + 1.0);
      f = lay(f, petal(pk, theta, len, wide * mix(0.5, 1.0, grow), seed, tip, root), S * 0.045);
    }
  }

  // Shadows stacked on a petal's rim or root would print as stray black
  // squares, so the petals' ink stops at a deep green.
  f = min(f, 0.68);

  // The logo in front: four round petals on the diagonals around a rounded
  // square, which becomes the dark heart of the flower. The petal size and
  // spacing match the mark in halftone-mark.tsx.
  vec2 pf = px - center - u_tilt * 16.0;
  float R = S * 0.17 * smoothstep(0.0, 0.8, front);
  float spread = R * 0.87 * front;
  float aa = u_cell * 0.9;
  float lobes = 0.0;
  for (int i = 0; i < 4; i++) {
    float a = (float(i) + 0.5) * 1.5707963 + 0.03 * sin(t * 0.5 + float(i));
    vec2 c = vec2(cos(a), sin(a)) * spread;
    float d = length(pf - c) - R;
    float r = clamp(length(pf - c) / R, 0.0, 1.0);
    float cover = 1.0 - smoothstep(-aa, aa, d);
    float grain = snoise((pf - c) / (R * 0.2) + float(i) * 9.0);
    // Kept in the middle of the ramp, so the logo stitches in green like
    // the petals round it instead of in near black.
    float ink = 0.26 + 0.18 * r * r + 0.26 * smoothstep(0.82, 0.97, r) + 0.03 * grain;
    f = lay(f, vec3(cover, ink, d), R * 0.35);
    lobes = max(lobes, 1.0 - smoothstep(0.0, R * 0.45, d));
  }
  // The round petals' shadows would stack up into near black where they
  // overlap and along their edges, so in and just round the logo the ink
  // stops at a deep green.
  f = min(f, mix(1.0, 0.72, lobes));
  vec2 q = vec2(pf.x + pf.y, pf.y - pf.x) * 0.7071068;
  float heart = roundBox(q, R * 0.667, R * 0.444) + R * 0.15 * (1.0 - front);
  float pad = roundBox(q, R * 0.3, R * 0.2);
  float inHeart = 1.0 - smoothstep(-aa, aa, heart);
  g_cover = max(g_cover, inHeart);
  f = mix(f, 0.74, inHeart);
  f = mix(f, 0.5, (1.0 - smoothstep(-aa, aa, pad)) * front);

  float behind = monitor(px, W, H) * (1.0 - g_cover) * (1.0 - g_near);
  gl_FragColor = vec4(clamp(f, 0.0, 1.0), behind, 0.0, 1.0);
}
`;

// One mark per cell, picked by how much ink the cell needs, with a 4 by 4
// ordered pattern deciding the cells that sit between two marks. Light cells
// get a dot, then a plus, a cross, and the darkest a solid square. The flower
// is inked in green and the monitor behind it in its own colour.
const GLYPHS = `
precision highp float;
uniform sampler2D u_field;
uniform vec2 u_grid;
uniform float u_cell;
uniform vec3 u_c0;
uniform vec3 u_c1;
uniform vec3 u_c2;
uniform vec3 u_m0;
uniform vec3 u_m1;
uniform vec3 u_m2;
uniform float u_fade;
uniform float u_ink;

vec3 ramp(vec3 a, vec3 b, vec3 c, float f) {
  return f < 0.5 ? mix(a, b, f * 2.0) : mix(b, c, f * 2.0 - 1.0);
}

float bayer2(vec2 c) {
  vec2 b = mod(c, 2.0);
  return 2.0 * abs(b.x - b.y) + b.y;
}

float boxDist(vec2 p, vec2 b) {
  vec2 q = abs(p) - b;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
}

float plus(vec2 p, float arm, float thick) {
  return min(boxDist(p, vec2(arm, thick)), boxDist(p, vec2(thick, arm)));
}

void main() {
  vec2 cell = floor(gl_FragCoord.xy / u_cell);
  vec4 s = texture2D(u_field, (cell + 0.5) / u_grid);
  bool flower = s.r >= s.g;
  // u_ink above 1 inks the flower heavier: denser stitches with bolder lines,
  // so it stands out on the light page. The monitor is never changed.
  float ink = flower ? u_ink : 1.0;
  float f = flower ? min(s.r * ink, 1.0) : s.g;
  float threshold = (4.0 * bayer2(cell) + bayer2(floor(cell / 2.0)) + 0.5) / 16.0;
  float level = floor(f * 4.0 + threshold);
  // The flower never gets the solid square, so it has no heavy dark blocks;
  // its densest stitch is the cross. The monitor behind keeps all five.
  if (flower) level = min(level, 3.0);

  vec2 p = (gl_FragCoord.xy - (cell + 0.5) * u_cell) / u_cell;
  float thick = max(0.09, 0.55 / u_cell) * ink;
  float d = 1.0;
  if (level >= 4.0) d = boxDist(p, vec2(0.4));
  else if (level >= 3.0) d = plus(vec2(p.x + p.y, p.y - p.x) * 0.7071068, 0.42, thick);
  else if (level >= 2.0) d = plus(p, 0.38, thick);
  else if (level >= 1.0) d = length(p) - 0.2 * ink;

  float soft = 0.6 / u_cell;
  float a = (1.0 - smoothstep(-soft, soft, d)) * u_fade;
  // The flower takes its colour from the lighter part of its ramp only, so
  // even its darkest stitches are a clear green and never read as black.
  vec3 col = s.r >= s.g ? ramp(u_c0, u_c1, u_c2, s.r * 0.9) : ramp(u_m0, u_m1, u_m2, s.g);
  gl_FragColor = vec4(col * a, a);
}
`;

const clamp01 = (x: number) => Math.min(Math.max(x, 0), 1);
const easeOut = (x: number) => 1 - Math.pow(1 - clamp01(x), 3);
// Starts gently and settles gently, so the flower unfolds rather than pops.
const easeInOut = (x: number) => (1 - Math.cos(Math.PI * clamp01(x))) / 2;

export function BloomField({ className }: { className?: string }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const root = document.documentElement;

    const gl = canvas.getContext("webgl", {
      alpha: true,
      antialias: false,
      premultipliedAlpha: true,
    });
    if (!gl) return;
    const halftone = createHalftone(gl, canvas, FIELD, GLYPHS);
    if (!halftone) return;
    const { field, dots, size } = halftone;

    const u = (program: WebGLProgram, name: string) =>
      gl.getUniformLocation(program, name);
    const fieldU = {
      size: u(field, "u_size"),
      cell: u(field, "u_cell"),
      time: u(field, "u_time"),
      open: u(field, "u_open"),
      tilt: u(field, "u_tilt"),
      beat: u(field, "u_beat"),
      cut: u(field, "u_cut"),
    };
    const dotsU = {
      c0: u(dots, "u_c0"),
      c1: u(dots, "u_c1"),
      c2: u(dots, "u_c2"),
      m0: u(dots, "u_m0"),
      m1: u(dots, "u_m1"),
      m2: u(dots, "u_m2"),
      fade: u(dots, "u_fade"),
      ink: u(dots, "u_ink"),
    };

    const reduce = motionStill();
    // The flower only grows on the first look. Coming back to the page, or
    // asking for less motion, shows it already open.
    let age = root.hasAttribute("data-intro-seen") || reduce.matches ? 99 : 0;
    if (reduce.matches) root.setAttribute("data-intro-seen", "");

    const tilt = { x: 0, y: 0, tx: 0, ty: 0 };
    const close = { now: 0, target: 0 };
    let colors: Rgb[] = [];
    let ink = 1;
    let cut = 0;
    let time = 0;
    let last = 0;
    let frame = 0;
    let visible = true;

    const readColors = () => {
      colors = [
        readColor(wrap, "--pulse-0", [0.79, 0.92, 0.84]),
        readColor(wrap, "--pulse-1", [0.24, 0.62, 0.41]),
        readColor(wrap, "--pulse-2", [0.05, 0.16, 0.11]),
        readColor(wrap, "--monitor-0", [0.87, 0.89, 0.94]),
        readColor(wrap, "--monitor-1", [0.56, 0.62, 0.78]),
        readColor(wrap, "--monitor-2", [0.18, 0.25, 0.47]),
      ];
      const style = getComputedStyle(wrap);
      const weight = parseFloat(style.getPropertyValue("--bloom-ink"));
      ink = weight > 0 ? weight : 1;
      cut = parseFloat(style.getPropertyValue("--bloom-cut")) || 0;
    };

    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      // Each cell needs about six real pixels for a plus or a cross to read,
      // so on a plain screen the cells grow.
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cell = Math.max(rect.width < 640 ? 3 : 3.5, 6 / dpr);
      halftone.resize(rect.width, rect.height, cell);
    };

    const draw = () => {
      const still = reduce.matches;
      const ring = (delay: number) =>
        easeInOut((age - 0.2 - delay) / OPEN_TIME);
      const shut = still ? 0 : close.now * SCROLL_CLOSE;
      const breath = still ? 0 : 0.03 * Math.sin((time * Math.PI * 2) / 6);
      const open = (delay: number) => {
        const r = ring(delay);
        return r * (1 - shut) + breath * r;
      };
      // A whole number of beats fits across the picture, so the trace loops
      // without a jump.
      const beat = Math.min(340, Math.max(200, size.w * 0.22));
      const loop = Math.ceil((size.w + beat * 0.6) / beat) * beat;

      halftone.draw(
        () => {
          gl.uniform2f(fieldU.size, size.w, size.h);
          gl.uniform1f(fieldU.cell, size.cellCss);
          gl.uniform1f(fieldU.time, time);
          gl.uniform3f(
            fieldU.open,
            open(RING_DELAY * 2),
            open(RING_DELAY),
            open(0),
          );
          gl.uniform2f(fieldU.tilt, tilt.x, tilt.y);
          gl.uniform3f(fieldU.beat, beat, beat / BEAT, loop);
          gl.uniform1f(fieldU.cut, cut);
        },
        () => {
          const [c0, c1, c2, m0, m1, m2] = colors;
          if (!c0 || !c1 || !c2 || !m0 || !m1 || !m2) return;
          gl.uniform3fv(dotsU.c0, c0);
          gl.uniform3fv(dotsU.c1, c1);
          gl.uniform3fv(dotsU.c2, c2);
          gl.uniform3fv(dotsU.m0, m0);
          gl.uniform3fv(dotsU.m1, m1);
          gl.uniform3fv(dotsU.m2, m2);
          gl.uniform1f(dotsU.fade, easeOut((age - 0.1) / 0.6));
          gl.uniform1f(dotsU.ink, ink);
        },
      );
    };

    const readScroll = () => {
      const rect = wrap.getBoundingClientRect();
      close.target = Math.min(Math.max(-rect.top / (rect.height * 0.85), 0), 1);
    };

    const tick = (now: number) => {
      const dt = last ? Math.min((now - last) / 1000, 0.1) : 0;
      last = now;
      time += dt;
      age += dt;
      if (age > OPEN_TIME + 1.5) root.setAttribute("data-intro-seen", "");

      readScroll();
      const ease = (rate: number) => 1 - Math.exp(-dt * rate);
      close.now += (close.target - close.now) * ease(6);
      tilt.x += (tilt.tx - tilt.x) * ease(3);
      tilt.y += (tilt.ty - tilt.y) * ease(3);

      draw();
      frame = requestAnimationFrame(tick);
    };

    const start = () => {
      cancelAnimationFrame(frame);
      last = 0;
      if (reduce.matches) {
        age = 99;
        root.setAttribute("data-intro-seen", "");
      }
      if (reduce.matches || !visible) {
        draw();
        return;
      }
      frame = requestAnimationFrame(tick);
    };

    const onMove = (event: PointerEvent) => {
      if (reduce.matches) return;
      const clamp = (v: number) => Math.max(-1, Math.min(1, v));
      tilt.tx = clamp((event.clientX / window.innerWidth - 0.5) * 2);
      tilt.ty = clamp((0.5 - event.clientY / window.innerHeight) * 2);
    };

    const sizeObserver = new ResizeObserver(() => {
      resize();
      draw();
    });
    const viewObserver = new IntersectionObserver(([entry]) => {
      visible = entry?.isIntersecting ?? true;
      start();
    });
    const themeObserver = new MutationObserver(() => {
      readColors();
      draw();
    });

    readColors();
    resize();
    start();
    sizeObserver.observe(wrap);
    viewObserver.observe(wrap);
    themeObserver.observe(root, {
      attributes: true,
      attributeFilter: ["class"],
    });
    reduce.addEventListener("change", start);
    window.addEventListener("pointermove", onMove, { passive: true });

    return () => {
      cancelAnimationFrame(frame);
      // Leaving part way through still counts as seen. The check skips the
      // instant unmount React does in development, before anything played.
      if (age > 0.5) root.setAttribute("data-intro-seen", "");
      sizeObserver.disconnect();
      viewObserver.disconnect();
      themeObserver.disconnect();
      reduce.removeEventListener("change", start);
      window.removeEventListener("pointermove", onMove);
      halftone.dispose();
    };
  }, []);

  return (
    <div ref={wrapRef} aria-hidden className={cn("bloom relative", className)}>
      <canvas ref={canvasRef} className="absolute inset-0 size-full" />
    </div>
  );
}
