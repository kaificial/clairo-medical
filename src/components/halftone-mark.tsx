"use client";

import { useEffect, useRef } from "react";

import {
  createHalftone,
  NOISE,
  readColor,
  type Rgb,
} from "@/components/halftone-gl";
import { Logo } from "@/components/logo";
import { motionStill } from "@/lib/motion";
import { cn } from "@/lib/utils";

// The Clairo mark drawn in the same halftone as the home page. The petals
// breathe and lean toward the pointer at slightly different depths, and the
// dots swell under it. A click gives the mark a springy quarter turn and
// sends a ring of green ink out through the dots. Left alone, it turns by
// itself now and then so it never looks frozen.

const TURN_TIME = 0.75;
const IDLE_TURN = 6;
const QUARTER = Math.PI / 2;

// Share of the box the mark fills. The rest is room for the halo of dots,
// the lean and the ripple.
const MARK_SHARE = 0.62;

const FIELD = `
precision highp float;
uniform vec2 u_size;
uniform float u_cell;
uniform float u_time;
uniform float u_turn;
uniform vec2 u_tilt;
uniform vec3 u_pointer;
uniform vec2 u_ripple;
uniform float u_flash;
${NOISE}

mat2 rot(float a) {
  float c = cos(a);
  float s = sin(a);
  return mat2(c, s, -s, c);
}

float roundBox(vec2 p, float halfSize, float r) {
  vec2 q = abs(p) - vec2(halfSize - r);
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

void main() {
  vec2 px = gl_FragCoord.xy * u_cell;
  float unit = 24.0 / (${MARK_SHARE} * min(u_size.x, u_size.y));
  vec2 p = (px - 0.5 * u_size) * unit;

  float spread = 4.7 + 0.16 * sin(u_time * 1.3);
  // The mark stands on its corner, petals on the diagonals.
  float angle = u_turn + 0.7853982;
  mat2 turn = rot(angle);
  float petals = 1e5;
  for (int i = 0; i < 4; i++) {
    float a = float(i) * 1.5707963;
    vec2 c = turn * vec2(cos(a), sin(a)) * spread;
    c += u_tilt * (0.45 + 0.3 * float(i));
    petals = min(petals, length(p - c) - 5.4);
  }
  float hole = roundBox(rot(-angle) * (p - u_tilt * 0.2), 3.6, 2.4);
  float d = max(petals, -hole);

  float n = snoise(p * 0.32 + vec2(u_time * 0.12, -u_time * 0.08));
  float inside = 1.0 - smoothstep(-0.15, 0.15, d);
  float dome = clamp(-d / 1.6, 0.0, 1.0);
  float body = 0.62 + 0.3 * dome + 0.05 * n;
  float halo = 0.4 * exp(-max(d, 0.0) / 1.1) * (0.7 + 0.3 * n);
  float f = mix(halo, body, inside);

  vec2 toPointer = px - u_pointer.xy;
  float reach = 0.1 * min(u_size.x, u_size.y);
  float touch = u_pointer.z * exp(-dot(toPointer, toPointer) / (2.0 * reach * reach));
  f += touch * mix(0.32, 0.2, inside);

  float radius = 3.0 + u_ripple.x * 17.0;
  float ring = exp(-pow((length(p) - radius) / 1.15, 2.0));
  ring *= u_ripple.y * (1.0 - smoothstep(0.35, 1.0, u_ripple.x));
  f += ring * mix(0.38, 0.18, inside);

  float fade = 1.0 - smoothstep(14.0, 18.5, length(p));
  float ink = max(ring, u_flash * inside);
  gl_FragColor = vec4(clamp(f, 0.0, 1.0) * fade, ink * fade, 0.0, 1.0);
}
`;

const DOTS = `
precision highp float;
uniform sampler2D u_field;
uniform vec2 u_grid;
uniform float u_cell;
uniform vec3 u_ink;
uniform vec3 u_ring;

void main() {
  vec2 cell = floor(gl_FragCoord.xy / u_cell);
  vec4 s = texture2D(u_field, (cell + 0.5) / u_grid);
  float d = length(gl_FragCoord.xy - (cell + 0.5) * u_cell);
  float r = sqrt(s.r) * u_cell * 0.6;
  float a = (1.0 - smoothstep(r - 0.6, r + 0.6, d)) * smoothstep(0.04, 0.1, s.r);
  vec3 col = mix(u_ink, u_ring, clamp(s.g * 1.4, 0.0, 1.0));
  gl_FragColor = vec4(col * a, a);
}
`;

// The same overshoot as the small mark's hover turn,
// cubic-bezier(0.34, 1.56, 0.64, 1).
function spring(t: number) {
  const curve = (s: number, a: number, b: number) =>
    3 * (1 - s) * (1 - s) * s * a + 3 * (1 - s) * s * s * b + s * s * s;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 20; i++) {
    const mid = (lo + hi) / 2;
    if (curve(mid, 0.34, 0.64) < t) lo = mid;
    else hi = mid;
  }
  return curve((lo + hi) / 2, 1.56, 1);
}

export function HalftoneMark({ className }: { className?: string }) {
  const wrapRef = useRef<HTMLButtonElement>(null);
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
      turn: u(field, "u_turn"),
      tilt: u(field, "u_tilt"),
      pointer: u(field, "u_pointer"),
      ripple: u(field, "u_ripple"),
      flash: u(field, "u_flash"),
    };
    const dotsU = {
      ink: u(dots, "u_ink"),
      ring: u(dots, "u_ring"),
    };

    const pointer = { x: 0, y: 0, tx: 0, ty: 0, amount: 0, target: 0 };
    const tilt = { x: 0, y: 0, tx: 0, ty: 0 };
    const turn = { from: 0, to: 0, age: TURN_TIME, angle: 0 };
    const ripple = { age: 9, strength: 0 };
    let colors: [Rgb, Rgb] = [
      [0, 0, 0],
      [0, 0, 0],
    ];
    let flash = 0;
    let flashTimer = 0;
    let idle = 0;
    let time = 0;
    let last = 0;
    let frame = 0;
    let visible = true;
    const reduce = motionStill();

    const readColors = () => {
      colors = [
        readColor(wrap, "--toner", [0.08, 0.08, 0.08]),
        readColor(wrap, "--mark-ring", [0.24, 0.62, 0.41]),
      ];
    };

    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      const side = Math.min(rect.width, rect.height);
      const cell = Math.min(7, Math.max(4, side / 42));
      halftone.resize(rect.width, rect.height, cell);
    };

    const draw = () =>
      halftone.draw(
        () => {
          gl.uniform2f(fieldU.size, size.w, size.h);
          gl.uniform1f(fieldU.cell, size.cellCss);
          gl.uniform1f(fieldU.time, time);
          gl.uniform1f(fieldU.turn, turn.angle);
          gl.uniform2f(fieldU.tilt, tilt.x, tilt.y);
          gl.uniform3f(fieldU.pointer, pointer.x, pointer.y, pointer.amount);
          gl.uniform2f(fieldU.ripple, ripple.age, ripple.strength);
          gl.uniform1f(fieldU.flash, flash);
        },
        () => {
          gl.uniform3fv(dotsU.ink, colors[0]);
          gl.uniform3fv(dotsU.ring, colors[1]);
        },
      );

    const spin = (strength: number) => {
      turn.from = turn.angle;
      turn.to -= QUARTER;
      turn.age = 0;
      ripple.age = 0;
      ripple.strength = strength;
      idle = 0;
    };

    const tick = (now: number) => {
      const dt = last ? Math.min((now - last) / 1000, 0.1) : 0;
      last = now;
      time += dt;
      idle += dt;
      if (idle > IDLE_TURN) spin(0.45);

      turn.age += dt;
      const t = Math.min(turn.age / TURN_TIME, 1);
      turn.angle = turn.from + (turn.to - turn.from) * spring(t);
      ripple.age += dt;

      const ease = (rate: number) => 1 - Math.exp(-dt * rate);
      pointer.x += (pointer.tx - pointer.x) * ease(12);
      pointer.y += (pointer.ty - pointer.y) * ease(12);
      pointer.amount += (pointer.target - pointer.amount) * ease(5);
      tilt.x += (tilt.tx - tilt.x) * ease(4);
      tilt.y += (tilt.ty - tilt.y) * ease(4);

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

    // With reduced motion a click tints the mark green for a moment instead
    // of turning it.
    const onClick = () => {
      if (!reduce.matches) {
        spin(1);
        return;
      }
      flash = 1;
      draw();
      window.clearTimeout(flashTimer);
      flashTimer = window.setTimeout(() => {
        flash = 0;
        draw();
      }, 450);
    };

    // The mark leans toward the pointer anywhere on the page, and the dots
    // swell only when the pointer is over it.
    const onMove = (event: PointerEvent) => {
      if (reduce.matches) return;
      const rect = wrap.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const lean = (v: number) => Math.max(-1, Math.min(1, v)) * 1.1;
      tilt.tx = lean((event.clientX - cx) / (window.innerWidth / 2));
      tilt.ty = lean((cy - event.clientY) / (window.innerHeight / 2));

      const inside =
        event.clientX >= rect.left &&
        event.clientX <= rect.right &&
        event.clientY >= rect.top &&
        event.clientY <= rect.bottom;
      if (!inside) {
        pointer.target = 0;
        return;
      }
      pointer.tx = event.clientX - rect.left;
      pointer.ty = rect.bottom - event.clientY;
      if (pointer.target === 0) {
        pointer.x = pointer.tx;
        pointer.y = pointer.ty;
      }
      pointer.target = 1;
    };
    const onLeave = () => {
      pointer.target = 0;
      tilt.tx = 0;
      tilt.ty = 0;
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
    wrap.dataset.ready = "";
    sizeObserver.observe(wrap);
    viewObserver.observe(wrap);
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });
    reduce.addEventListener("change", start);
    wrap.addEventListener("click", onClick);
    window.addEventListener("pointermove", onMove, { passive: true });
    document.documentElement.addEventListener("pointerleave", onLeave);

    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(flashTimer);
      sizeObserver.disconnect();
      viewObserver.disconnect();
      themeObserver.disconnect();
      reduce.removeEventListener("change", start);
      wrap.removeEventListener("click", onClick);
      window.removeEventListener("pointermove", onMove);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      delete wrap.dataset.ready;
      halftone.dispose();
    };
  }, []);

  return (
    <button
      ref={wrapRef}
      type="button"
      aria-label="Turn the Clairo mark"
      className={cn(
        "halftone-mark group/mark focus-visible:ring-ring/70 relative block size-56 cursor-pointer rounded-md outline-none focus-visible:ring-[3px]",
        className,
      )}
    >
      <Logo className="text-foreground absolute inset-[19%] size-[62%] transition-opacity duration-500 group-data-[ready]/mark:opacity-0" />
      <canvas
        ref={canvasRef}
        aria-hidden
        className="absolute inset-0 size-full opacity-0 transition-opacity duration-500 group-data-[ready]/mark:opacity-100"
      />
    </button>
  );
}
