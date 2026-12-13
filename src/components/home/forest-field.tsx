"use client";

import { useEffect, useRef } from "react";

import {
  createHalftone,
  DOTS,
  NOISE,
  readColor,
  type Rgb,
} from "@/components/halftone-gl";
import { motionStill } from "@/lib/motion";
import { cn } from "@/lib/utils";

// A misty pine forest in the same halftone as the heartbeat. Five rows of
// trees step back into the haze, each standing on its own rolling hill, with
// fog pooled at their feet and light falling through at a slant. Gusts of
// wind roll across the treetops, the rows shift a little under the pointer,
// and at night the forest turns to silhouette against a lit sky, with
// fireflies down in the dark.

const SPEED = 0.7;

const FIELD = `
precision highp float;
uniform vec2 u_size;
uniform float u_cell;
uniform float u_time;
uniform float u_look;
uniform float u_night;
${NOISE}

float hash(float n) { return fract(sin(n * 127.1) * 43758.5453); }

float fbm(vec2 p) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 3; i++) {
    s += a * snoise(p);
    p = p * 2.07 + vec2(13.1, 5.7);
    a *= 0.5;
  }
  return s;
}

float groundAt(float x, float depth, float H) {
  float amp = H * mix(0.13, 0.015, depth);
  return amp * (snoise(vec2(x / mix(520.0, 900.0, depth), depth * 7.3))
    + 0.35 * snoise(vec2(x / 170.0, depth * 3.1 + 2.0)));
}

// One tree. x is how much of this spot it covers, y is how much light it
// catches there.
vec2 tree(vec2 pos, float i, float depth, float spacing, vec2 hr, float ground, float presence, float H) {
  float seed = i * 7.31 + depth * 113.7;
  float r1 = hash(seed);
  float r2 = hash(seed + 1.7);
  float r3 = hash(seed + 3.1);
  if (hash(seed + 5.9) > presence) return vec2(0.0);

  float cx = (i + 0.5 + (r1 - 0.5) * 0.9) * spacing;
  float h = mix(hr.x, hr.y, r2);
  float gy = ground + groundAt(cx, depth, H) - H * 0.02;
  float u = (pos.y - gy) / h;
  if (u < -0.02 || u > 1.02) return vec2(0.0);

  float gust = snoise(vec2(cx / 520.0 - u_time * 0.22, depth * 3.1));
  float sway = (0.65 * gust + 0.35 * sin(u_time * 1.3 + r3 * 6.283)) * h * 0.02;
  float dx = pos.x - cx - sway * u * u;
  float aa = u_cell * 0.7;
  float grain = snoise((pos - vec2(sway * u * u, 0.0)) / (h * 0.035) + seed);

  if (r3 > 0.8 && depth > 0.2 && depth < 0.8) {
    vec2 c = vec2(cx + sway * 0.6, gy + h * 0.6);
    vec2 d = (pos - c) / vec2(h * 0.34, h * 0.4);
    float rr = length(d);
    float edge = 0.86 + 0.32 * fbm((pos - c) / (h * 0.11) + seed);
    float crown = 1.0 - smoothstep(edge - 0.04, edge + 0.04, rr);
    float tw = h * 0.025 + u_cell * 0.3;
    float trunk = (1.0 - smoothstep(tw - aa, tw + aa, abs(dx))) * step(0.0, u) * step(u, 0.6);
    float lit = clamp(0.5 - 0.45 * d.x + 0.35 * d.y + 0.25 * grain, 0.0, 1.0);
    return vec2(max(crown, trunk), lit * crown);
  }

  float crownBase = 0.1 + 0.08 * r1;
  float cu = clamp((u - crownBase) / (1.0 - crownBase), 0.0, 1.0);
  float tiers = 7.0 + floor(r2 * 5.0);
  float s = fract(cu * tiers + r3);
  float limb = 0.82 + 0.36 * hash(floor(cu * tiers + r3) + seed);
  float hw = h * (0.19 + 0.07 * r3) * pow(1.0 - cu, 0.95) * (1.0 - 0.32 * s) * mix(1.0, limb, smoothstep(0.05, 0.3, cu));
  hw *= 1.0 + 0.4 * snoise(vec2(dx, pos.y) / (h * 0.05) + seed);
  float under = step(crownBase + 0.04 * snoise(vec2(dx / 9.0, seed)), u) * step(u, 1.0);
  float crown = (1.0 - smoothstep(hw - aa, hw + aa, abs(dx))) * under;

  float tw = h * 0.014 + u_cell * 0.3;
  float trunk = (1.0 - smoothstep(tw - aa, tw + aa, abs(dx))) * step(0.0, u) * step(u, crownBase + 0.1);

  float side = clamp(0.5 - 0.5 * dx / max(hw, 1.0), 0.0, 1.0);
  float lit = clamp(0.55 * side + 0.35 * s + 0.2 * grain, 0.0, 1.0);
  return vec2(max(crown, trunk), lit * crown);
}

vec2 row(vec2 pos, float depth, float spacing, vec2 hr, float ground, float presence, float H) {
  float i0 = floor(pos.x / spacing);
  vec2 acc = vec2(0.0);
  for (int k = -3; k <= 3; k++) {
    vec2 t = tree(pos, i0 + float(k), depth, spacing, hr, ground, presence, H);
    acc.y = mix(acc.y, t.y, t.x);
    acc.x = max(acc.x, t.x);
  }
  return acc;
}

void main() {
  vec2 pos = gl_FragCoord.xy * u_cell;
  float H = u_size.y;
  float t = u_time;
  float aa = u_cell * 0.7;

  float f = 0.07 * smoothstep(H * 0.9, H * 0.3, pos.y);

  for (int n = 0; n < 5; n++) {
    float depth = float(n) / 4.0;
    float spacing = mix(22.0, 130.0, depth * depth);
    vec2 hr = H * vec2(mix(0.18, 0.62, depth), mix(0.4, 1.1, depth));
    float ground = H * mix(0.4, 0.03, depth);
    float presence = mix(1.0, 0.55, depth);
    float dens = mix(0.2, 0.96, pow(depth, 0.8));
    vec2 p = pos - vec2(u_look * (4.0 + depth * 16.0), 0.0);

    vec2 tr = row(p, depth, spacing, hr, ground, presence, H);
    f = mix(f, dens * (1.0 - 0.3 * tr.y), tr.x);

    float floorY = ground + groundAt(p.x, depth, H);
    float hill = smoothstep(aa, -aa, p.y - floorY);
    f = mix(f, dens * (0.88 + 0.12 * snoise(p / 9.0 + depth * 9.0)), hill);

    if (n < 4) {
      float drift = fbm(vec2(p.x / 260.0 - t * 0.03 * (1.0 + depth * 2.0), p.y / 55.0 + depth * 4.0));
      float fog = smoothstep(floorY + H * 0.24, floorY - H * 0.06, p.y) * (0.55 + 0.45 * drift);
      f *= 1.0 - fog * mix(0.6, 0.32, depth);
    }
  }

  float brush = H * (0.03 + 0.08 * max(fbm(vec2(pos.x / 55.0, 3.0)), 0.0));
  brush += H * 0.03 * snoise(vec2(pos.x / 6.0, pos.y / 9.0 + t * 0.2));
  brush += H * 0.05 * pow(max(snoise(vec2(pos.x / 5.0, 0.4 + t * 0.15)), 0.0), 2.0);
  float low = smoothstep(aa, -aa, pos.y - brush);
  float leaf = snoise(pos / 5.0 + 4.0);
  f = mix(f, 0.9 + 0.08 * leaf, low);

  float across = pos.x + pos.y * 0.6;
  float ray = smoothstep(0.15, 0.75, snoise(vec2(across / 75.0 + t * 0.015, t * 0.04)));
  ray *= smoothstep(H * 0.05, H * 0.75, pos.y) * (0.6 + 0.4 * sin(t * 0.25));
  f *= 1.0 - 0.32 * ray;

  // The night sky keeps some light all the way up, so the tallest crowns
  // still show against it.
  float glow = mix(0.3, 0.85, pow(smoothstep(H, H * 0.1, pos.y), 1.1));
  f = mix(f, pow(1.0 - f, 1.6) * glow, u_night);
  f *= smoothstep(H, H * 0.86, pos.y);

  float ink = 0.0;
  if (u_night > 0.5 && pos.y < H * 0.55) {
    vec2 g = vec2(80.0, 46.0);
    vec2 id = floor(pos / g);
    float hx = hash(id.x * 13.7 + id.y * 71.3);
    float hy = hash(id.x * 5.3 + id.y * 29.9 + 3.0);
    vec2 wander = 0.15 * vec2(sin(t * 0.7 + hx * 40.0), cos(t * 0.5 + hy * 40.0));
    vec2 fly = (id + 0.2 + 0.6 * vec2(hx, hy) + wander) * g;
    float blink = pow(max(sin(t * 0.9 + hx * 30.0), 0.0), 8.0) * step(0.55, hy);
    float d = length(pos - fly);
    ink = blink * exp(-d * d / (2.0 * pow(u_cell * 0.9, 2.0)));
    f = max(f, ink);
  }

  gl_FragColor = vec4(clamp(f, 0.0, 1.0), ink, 0.0, 1.0);
}
`;

export function ForestField({ className }: { className?: string }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;

    const gl = canvas.getContext("webgl", {
      alpha: true,
      antialias: false,
      premultipliedAlpha: true,
    });
    if (!gl) return;

    const halftone = createHalftone(gl, canvas, FIELD, DOTS);
    if (!halftone) return;
    const { field, dots, size } = halftone;

    const u = (program: WebGLProgram, name: string) =>
      gl.getUniformLocation(program, name);
    const fieldU = {
      size: u(field, "u_size"),
      cell: u(field, "u_cell"),
      time: u(field, "u_time"),
      look: u(field, "u_look"),
      night: u(field, "u_night"),
    };
    const dotsU = {
      c0: u(dots, "u_c0"),
      c1: u(dots, "u_c1"),
      c2: u(dots, "u_c2"),
    };

    const look = { x: 0, target: 0 };
    let colors: [Rgb, Rgb, Rgb] = [
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ];
    let night = 0;
    let time = 20;
    let last = 0;
    let frame = 0;
    let visible = false;
    const reduce = motionStill();

    const readTheme = () => {
      colors = [
        readColor(wrap, "--pulse-0", [0.8, 0.93, 0.86]),
        readColor(wrap, "--pulse-1", [0.25, 0.64, 0.43]),
        readColor(wrap, "--pulse-2", [0.05, 0.16, 0.11]),
      ];
      night = document.documentElement.classList.contains("dark") ? 1 : 0;
    };

    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      halftone.resize(rect.width, rect.height, rect.width < 640 ? 3.5 : 4);
    };

    const draw = () =>
      halftone.draw(
        () => {
          gl.uniform2f(fieldU.size, size.w, size.h);
          gl.uniform1f(fieldU.cell, size.cellCss);
          gl.uniform1f(fieldU.time, time);
          gl.uniform1f(fieldU.look, look.x);
          gl.uniform1f(fieldU.night, night);
        },
        () => {
          gl.uniform3fv(dotsU.c0, colors[0]);
          gl.uniform3fv(dotsU.c1, colors[1]);
          gl.uniform3fv(dotsU.c2, colors[2]);
        },
      );

    const tick = (now: number) => {
      const dt = last ? Math.min((now - last) / 1000, 0.1) : 0;
      last = now;
      time += dt * SPEED;
      look.x += (look.target - look.x) * (1 - Math.exp(-dt * 3));
      draw();
      frame = requestAnimationFrame(tick);
    };

    const start = () => {
      cancelAnimationFrame(frame);
      last = 0;
      if (reduce.matches || !visible) {
        draw();
        return;
      }
      frame = requestAnimationFrame(tick);
    };

    const onMove = (event: PointerEvent) => {
      const rect = wrap.getBoundingClientRect();
      look.target = ((event.clientX - rect.left) / rect.width - 0.5) * 2;
    };
    const onLeave = () => {
      look.target = 0;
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
      readTheme();
      draw();
    });

    readTheme();
    resize();
    draw();
    wrap.dataset.ready = "";
    sizeObserver.observe(wrap);
    viewObserver.observe(wrap);
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });
    reduce.addEventListener("change", start);
    wrap.addEventListener("pointermove", onMove);
    wrap.addEventListener("pointerleave", onLeave);

    return () => {
      cancelAnimationFrame(frame);
      sizeObserver.disconnect();
      viewObserver.disconnect();
      themeObserver.disconnect();
      reduce.removeEventListener("change", start);
      wrap.removeEventListener("pointermove", onMove);
      wrap.removeEventListener("pointerleave", onLeave);
      halftone.dispose();
    };
  }, []);

  return (
    <div
      ref={wrapRef}
      aria-hidden
      className={cn("pulse forest-field relative w-full", className)}
    >
      <canvas ref={canvasRef} className="absolute inset-0 size-full" />
    </div>
  );
}
