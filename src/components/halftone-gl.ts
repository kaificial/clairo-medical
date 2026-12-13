// The pieces every halftone picture on the site shares. Each picture is drawn
// in two passes: a shader works out how much ink each cell of a coarse grid
// gets, into a tiny texture, then a second shader draws one mark per cell at
// full resolution. That keeps the marks crisp and the work small.

const VERTEX = `
attribute vec2 a_pos;
void main() { gl_Position = vec4(a_pos, 0.0, 1.0); }
`;

// 2D simplex noise by Ian McEwan and Ashima Arts, MIT licence.
export const NOISE = `
vec3 permute(vec3 x) { return mod(((x * 34.0) + 1.0) * x, 289.0); }
float snoise(vec2 v) {
  const vec4 C = vec4(0.211324865405187, 0.366025403784439, -0.577350269189626, 0.024390243902439);
  vec2 i = floor(v + dot(v, C.yy));
  vec2 x0 = v - i + dot(i, C.xx);
  vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  vec4 x12 = x0.xyxy + C.xxzz;
  x12.xy -= i1;
  i = mod(i, 289.0);
  vec3 p = permute(permute(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));
  vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);
  m = m * m;
  m = m * m;
  vec3 x = 2.0 * fract(p * C.www) - 1.0;
  vec3 h = abs(x) - 0.5;
  vec3 ox = floor(x + 0.5);
  vec3 a0 = x - ox;
  m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
  vec3 g;
  g.x = a0.x * x0.x + h.x * x0.y;
  g.yz = a0.yz * x12.xz + h.yz * x12.yw;
  return 130.0 * dot(m, g);
}
`;

// Round dots that grow with the ink, shaded along a three colour ramp.
export const DOTS = `
precision highp float;
uniform sampler2D u_field;
uniform vec2 u_grid;
uniform float u_cell;
uniform vec3 u_c0;
uniform vec3 u_c1;
uniform vec3 u_c2;

void main() {
  vec2 cell = floor(gl_FragCoord.xy / u_cell);
  vec4 s = texture2D(u_field, (cell + 0.5) / u_grid);
  float f = s.r;
  float d = length(gl_FragCoord.xy - (cell + 0.5) * u_cell);
  float r = sqrt(f) * u_cell * 0.58;
  float a = (1.0 - smoothstep(r - 0.6, r + 0.6, d)) * smoothstep(0.03, 0.09, f);
  vec3 col = f < 0.5 ? mix(u_c0, u_c1, f * 2.0) : mix(u_c1, u_c2, f * 2.0 - 1.0);
  col = mix(col, u_c2, s.g);
  gl_FragColor = vec4(col * a, a);
}
`;

export type Rgb = [number, number, number];

export function readColor(el: Element, name: string, fallback: Rgb): Rgb {
  const hex = getComputedStyle(el).getPropertyValue(name).trim();
  const match = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!match?.[1]) return fallback;
  const n = parseInt(match[1], 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function compile(gl: WebGLRenderingContext, fragment: string) {
  const program = gl.createProgram();
  const shaders: WebGLShader[] = [];
  const parts: [number, string][] = [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, fragment],
  ];
  let ok = true;
  for (const [type, source] of parts) {
    const shader = gl.createShader(type);
    if (!shader) {
      ok = false;
      break;
    }
    shaders.push(shader);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      ok = false;
      break;
    }
    gl.attachShader(program, shader);
  }
  if (ok) {
    gl.bindAttribLocation(program, 0, "a_pos");
    gl.linkProgram(program);
    ok = gl.getProgramParameter(program, gl.LINK_STATUS) === true;
  }
  // A linked program keeps its own copy, so the shaders can go either way.
  for (const shader of shaders) gl.deleteShader(shader);
  if (ok) return program;
  gl.deleteProgram(program);
  return null;
}

/** The size of the coarse grid and of the canvas behind it. */
type HalftoneSize = {
  w: number;
  h: number;
  cols: number;
  rows: number;
  cellCss: number;
  cellPx: number;
};

/**
 * Sets up the two pass drawing on a canvas: both programs, the full screen
 * triangle and the small texture the first pass draws into. The caller sets
 * its own uniforms in the two callbacks it hands to draw.
 */
export function createHalftone(
  gl: WebGLRenderingContext,
  canvas: HTMLCanvasElement,
  fieldSource: string,
  dotsSource: string,
) {
  const field = compile(gl, fieldSource);
  const dots = compile(gl, dotsSource);
  if (!field || !dots) {
    gl.deleteProgram(field);
    gl.deleteProgram(dots);
    return null;
  }

  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 3, -1, -1, 3]),
    gl.STATIC_DRAW,
  );
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const framebuffer = gl.createFramebuffer();

  const size: HalftoneSize = {
    w: 0,
    h: 0,
    cols: 0,
    rows: 0,
    cellCss: 4,
    cellPx: 4,
  };

  const resize = (width: number, height: number, cellCss: number) => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    size.cellPx = Math.max(3, Math.round(cellCss * dpr));
    size.cellCss = size.cellPx / dpr;
    size.w = width;
    size.h = height;
    canvas.width = Math.max(1, Math.round(width * dpr));
    canvas.height = Math.max(1, Math.round(height * dpr));
    size.cols = Math.ceil(canvas.width / size.cellPx);
    size.rows = Math.ceil(canvas.height / size.cellPx);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      size.cols,
      size.rows,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      null,
    );
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      texture,
      0,
    );
  };

  const draw = (
    setField: (program: WebGLProgram) => void,
    setDots: (program: WebGLProgram) => void,
  ) => {
    if (!size.cols || !size.rows) return;

    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.viewport(0, 0, size.cols, size.rows);
    gl.useProgram(field);
    setField(field);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(dots);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(gl.getUniformLocation(dots, "u_field"), 0);
    gl.uniform2f(gl.getUniformLocation(dots, "u_grid"), size.cols, size.rows);
    gl.uniform1f(gl.getUniformLocation(dots, "u_cell"), size.cellPx);
    setDots(dots);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  const dispose = () => {
    gl.deleteTexture(texture);
    gl.deleteFramebuffer(framebuffer);
    gl.deleteBuffer(buffer);
    gl.deleteProgram(field);
    gl.deleteProgram(dots);
  };

  return { field, dots, size, resize, draw, dispose };
}
