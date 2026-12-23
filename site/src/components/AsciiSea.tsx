'use client';
// The orcas of the web panel (panel/src/scene/AsciiSea.tsx) without its run marks, on plain
// WebGL 2 so that this page does not load three.js. Decoration only.
import { useEffect, useRef } from 'react';

const GLYPHS = " .'`,:;-~=+<>icvoxzsaenCJUOQ0Z8%&$#@MW";
const CELL = { x: 5.5, y: 9 };
// Where each orca swims: its lane (share of the height), size, speed, start and how much it weaves.
const POD = [
  { lane: 0.44, size: 1, speed: 1, start: 0.56, weave: 0.1 },
  { lane: 0.88, size: 0.36, speed: 1.02, start: 0.66, weave: 0.1 },
  { lane: 0.74, size: 0.8, speed: 0.94, start: 0.24, weave: 0.08 },
  { lane: 0.22, size: 0.62, speed: 0.97, start: 0.92, weave: 0.07 },
];
const LIGHT = { uSky: '#dbe8ee', uWater: '#8fb3c4', uBody: '#14161c' };
const DARK = { uSky: '#0b1a22', uWater: '#2c5568', uBody: '#dcebf2' };

const VERTEX = '#version 300 es\nin vec2 position; void main() { gl_Position = vec4(position, 0.0, 1.0); }';
const FRAGMENT = /* glsl */ `#version 300 es
  precision highp float;
  out vec4 pixel;
  #define POD ${POD.length}
  uniform vec2 uSize, uCell;
  uniform float uRatio, uTime, uSwim;
  uniform vec4 uOrcas[POD];   // x, y, heading, half length
  uniform float uBends[POD];
  uniform sampler2D uGlyphs;
  uniform vec3 uSky, uWater, uBody;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  // Below 1 inside a turned ellipse.
  float oval(vec2 p, vec2 at, vec2 radius, float turn) {
    p -= at;
    p = vec2(cos(turn) * p.x + sin(turn) * p.y, cos(turn) * p.y - sin(turn) * p.x);
    return length(p / radius);
  }

  // The nose is at x = 1 and the tail at x = -1. Above 0.5 is inside.
  float orca(vec2 p, float beat, float bend) {
    float back = smoothstep(0.45, -1.1, p.x);
    p.y -= bend * p.x * p.x * sign(-p.x) * 0.5 + sin(beat + p.x * 2.2) * 0.075 * back;
    float side = abs(p.y);
    float t = clamp((1.0 - p.x) * 0.5, 0.0, 1.0);
    float width = max(0.245 * pow(max(sin(3.14159 * pow(t, 0.62)), 0.0), 0.72), t > 0.6 ? 0.035 : 0.0);
    float body = p.x > 1.0 || p.x < -0.97 ? 0.0 : 1.0 - smoothstep(0.86, 1.08, side / max(width, 0.001));
    float fins = 1.0 - smoothstep(0.85, 1.1, oval(vec2(p.x, side), vec2(0.3, 0.32), vec2(0.19, 0.075), -2.25));
    // The flukes look shorter as the tail goes up and down.
    float beatLength = 0.105 + 0.03 * cos(beat - 2.2);
    float flukes = 1.0 - smoothstep(0.85, 1.12, oval(vec2(p.x, side), vec2(-1.02, 0.14), vec2(0.19, beatLength * 0.75), -1.95));
    return max(body, max(fins, flukes));
  }

  bool inOrca(vec2 at, int i) {
    vec4 o = uOrcas[i];
    vec2 d = (at - o.xy) / o.w;
    vec2 p = vec2(cos(o.z) * d.x + sin(o.z) * d.y, cos(o.z) * d.y - sin(o.z) * d.x);
    // The box around an orca, so the open water stays cheap.
    if (abs(p.x) > 1.3 || abs(p.y) > 0.75) return false;
    return orca(p, uSwim * (1.3 - 0.35 * o.w / 160.0) + float(i) * 1.9, uBends[i]) > 0.5;
  }

  void main() {
    vec2 px = vec2(gl_FragCoord.x / uRatio, uSize.y - gl_FragCoord.y / uRatio);
    vec2 cell = floor(px / uCell);
    vec2 at = (cell + 0.5) * uCell;

    float swell = noise(at * vec2(0.012, 0.022) + vec2(-uTime * 0.35, uTime * 0.12)) * 0.65
                + noise(at * vec2(0.035, 0.06) + vec2(-uTime * 0.6, -uTime * 0.2)) * 0.35;
    float water = smoothstep(0.46, 0.85, swell) * 0.4;

    bool isOrca = false, isEdge = false;
    for (int i = 0; i < POD; i++) {
      vec4 o = uOrcas[i];
      vec2 d = (at - o.xy) / o.w;
      if (dot(d, d) > 5.0) continue;
      vec2 p = vec2(cos(o.z) * d.x + sin(o.z) * d.y, cos(o.z) * d.y - sin(o.z) * d.x);
      if (!isOrca && inOrca(at, i)) {
        // Hollow: only the cells at the rim are drawn. An orca covers the ones after it.
        isOrca = true;
        isEdge = !(inOrca(at + vec2(uCell.x, 0.0), i) && inOrca(at - vec2(uCell.x, 0.0), i)
          && inOrca(at + vec2(0.0, uCell.y), i) && inOrca(at - vec2(0.0, uCell.y), i));
      }
      // The wake opens behind the tail.
      float behind = -p.x - 1.05;
      if (behind > 0.0) water += exp(-pow((abs(p.y) - behind * 0.3) / 0.07, 2.0)) * exp(-behind * 2.4) * 0.4;
    }

    float level = isOrca ? (isEdge ? 0.8 : 0.0) : min(water, 0.5);
    // Each cell picks a new neighbor on the ramp in its own rhythm.
    float seed = hash(cell);
    float turn = floor(uTime * (isOrca ? 7.0 : 2.5) * (0.5 + seed) + seed * 40.0);
    float jitter = (hash(cell + turn * 0.137) - 0.5) * (isOrca ? 11.0 : 4.0);
    float glyph = level < 0.02 ? 0.0 : clamp(floor(level * float(${GLYPHS.length - 1}) + jitter), 1.0, float(${GLYPHS.length - 1}));
    vec3 color = isOrca ? uBody : uWater;
    float strength = isOrca ? 1.0 : 0.35 + water;

    vec2 inside = fract(px / uCell);
    float ink = texture(uGlyphs, vec2((glyph + inside.x) / ${GLYPHS.length}.0, 1.0 - inside.y)).a;
    pixel = vec4(mix(uSky, color, ink * strength), 1.0);
  }
`;

/** Every glyph in one row, at four times its size on screen. */
function drawGlyphs() {
  const canvas = document.createElement('canvas');
  const [w, h] = [CELL.x * 4, CELL.y * 4];
  canvas.width = w * GLYPHS.length;
  canvas.height = h;
  const pen = canvas.getContext('2d')!;
  pen.font = `600 ${h * 0.92}px ui-monospace, Consolas, Menlo, monospace`;
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  pen.fillStyle = '#fff';
  [...GLYPHS].forEach((glyph, i) => pen.fillText(glyph, (i + 0.5) * w, h * 0.53, w));
  return canvas;
}

function start(canvas: HTMLCanvasElement): () => void {
  const gl = canvas.getContext('webgl2', { antialias: false });
  if (!gl) return () => {};
  const program = gl.createProgram()!;
  for (const [type, code] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, code);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.bindAttribLocation(program, 0, 'position');
  gl.linkProgram(program);
  // The plain background stays where the shader does not run.
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    if (!gl.isContextLost()) console.warn('ascii sea:', gl.getProgramInfoLog(program));
    return () => {};
  }
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, drawGlyphs());
  for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE);
  for (const zoom of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, zoom, gl.LINEAR);

  const at = (name: string) => gl.getUniformLocation(program, name);
  const places = { size: at('uSize'), ratio: at('uRatio'), time: at('uTime'), swim: at('uSwim'), orcas: at('uOrcas'), bends: at('uBends') };
  gl.uniform2f(at('uCell'), CELL.x, CELL.y);

  let [time, last, frame, visible] = [0, 0, 0, true];
  const draw = () => {
    const { clientWidth: width, clientHeight: height } = canvas;
    const ratio = Math.min(devicePixelRatio, 2);
    const [w, h] = [Math.round(width * ratio), Math.round(height * ratio)];
    if (canvas.width !== w || canvas.height !== h) [canvas.width, canvas.height] = [w, h];
    gl.viewport(0, 0, w, h);
    gl.uniform2f(places.size, width, height);
    gl.uniform1f(places.ratio, ratio);
    gl.uniform1f(places.time, time);
    gl.uniform1f(places.swim, time * 3);
    const half = Math.min(height * 0.5, width * 0.42, 310);
    const wave = (Math.PI * 2) / 620;
    const orcas = POD.flatMap(({ lane, size, speed, start, weave }, i) => {
      const length = half * size;
      const span = width + length * 4;
      const x = ((start * span + time * 34 * speed) % span) - length * 2;
      const sway = Math.min(height, 440) * weave;
      return [x, height * lane + Math.sin(x * wave + i * 2) * sway, Math.atan(Math.cos(x * wave + i * 2) * sway * wave), length];
    });
    gl.uniform4fv(places.orcas, orcas);
    gl.uniform1fv(places.bends, POD.map((_, i) => Math.sin(orcas[i * 4] * wave + i * 2) * 0.22));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  const paint = () => {
    const colors = document.documentElement.classList.contains('dark') ? DARK : LIGHT;
    for (const [name, hex] of Object.entries(colors)) gl.uniform3fv(at(name), [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255));
    draw();
  };
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const tick = (now: number) => {
    time += Math.min((now - last) / 1000, 0.05);
    last = now;
    draw();
    frame = requestAnimationFrame(tick);
  };
  const run = () => {
    cancelAnimationFrame(frame);
    if (visible && !calm.matches) frame = requestAnimationFrame(tick);
  };

  paint();
  run();
  const theme = new MutationObserver(paint);
  theme.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  const resize = new ResizeObserver(draw);
  resize.observe(canvas);
  const sight = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; run(); });
  sight.observe(canvas);
  calm.addEventListener('change', run);
  return () => {
    cancelAnimationFrame(frame);
    for (const observer of [theme, resize, sight]) observer.disconnect();
    calm.removeEventListener('change', run);
  };
}

export function AsciiSea() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => start(canvas.current!), []);
  return <canvas ref={canvas} aria-hidden="true" className="absolute inset-0 size-full" />;
}
