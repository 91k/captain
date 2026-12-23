// Orcas seen from above, outlined in characters that keep changing, all in one shader.
//
// Every colored mark on the water is one recorded run, newest at the right. The
// marks keep their character, and the orcas swim over them.
// Only decoration for a screen reader: the chart, the lists and the logs hold the same data.

import { Component, useEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { CanvasTexture, Color, DataTexture, LinearFilter, Vector2, Vector4 } from 'three';
import type { RecentRun } from '../api';
import { challenge, OUTCOME, reasonText, seconds, when } from '../words';

const COLUMNS = 30;
const ROWS = 8;
const CELL = { x: 5.5, y: 9 };
// From empty to dense. The last three are the marks for solved, not solved and could not run.
const GLYPHS = " .'`,:;-~=+<>icvoxzsaenCJUOQ0Z8%&$#@MW" + '+X!';
const RAMP = GLYPHS.length - 3;
const calm = matchMedia('(prefers-reduced-motion: reduce)');

// Where each orca swims: its lane (share of the height), size, speed, start and how much it weaves.
const POD = [
  { lane: 0.42, size: 1, speed: 1, start: 0.62, weave: 0.1 },
  { lane: 0.86, size: 0.36, speed: 1.02, start: 0.7, weave: 0.1 },
  { lane: 0.68, size: 0.8, speed: 0.94, start: 0.3, weave: 0.08 },
  { lane: 0.26, size: 0.68, speed: 0.97, start: 0, weave: 0.07 }
];

const LIGHT = { sky: '#dbe8ee', water: '#8fb3c4', body: '#14161c', success: '#1f6f9c', fail: '#d10026', error: '#a86f00' };
const DARK = { sky: '#0b1a22', water: '#2c5568', body: '#dcebf2', success: '#5cb3e2', fail: '#ff5168', error: '#f0ad2e' };

const VERTEX = 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }';
const FRAGMENT = /* glsl */ `
  #define POD ${POD.length}
  uniform vec2 uSize, uCell, uRunsFrom, uRunsStep;
  uniform float uRatio, uTime, uSwim, uRipple;
  uniform vec4 uOrcas[POD];   // x, y, heading, half length
  uniform float uBends[POD];
  uniform sampler2D uGlyphs, uRuns;
  uniform vec3 uSky, uWater, uBody, uSolved, uFailed, uErrored;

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
    float ring = length(at - vec2(uSize.x * 0.97, uSize.y * 0.5)) - uRipple * 420.0;
    water += exp(-ring * ring / 500.0) * max(0.0, 1.0 - uRipple / 2.5) * 0.6;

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
    float glyph = level < 0.02 ? 0.0 : clamp(floor(level * float(${RAMP - 1}) + jitter), 1.0, float(${RAMP - 1}));
    vec3 color = isOrca ? uBody : uWater;
    float strength = isOrca ? 1.0 : 0.35 + water;

    vec2 slot = floor((px - uRunsFrom) / uRunsStep);
    if (slot.x >= 0.0 && slot.y >= 0.0 && slot.x < ${COLUMNS}.0 && slot.y < ${ROWS}.0) {
      vec2 mark = floor((uRunsFrom + (slot + 0.5) * uRunsStep) / uCell);
      float status = floor(texture2D(uRuns, (slot + 0.5) / vec2(${COLUMNS}.0, ${ROWS}.0)).r * 255.0 + 0.5);
      if (cell == mark && status > 0.5 && !isOrca) {
        glyph = float(${RAMP}) + status - 1.0;
        color = status < 1.5 ? uSolved : status < 2.5 ? uFailed : uErrored;
        strength = status < 1.5 ? 0.6 : 1.0;
      }
    }

    vec2 inside = fract(px / uCell);
    float ink = texture2D(uGlyphs, vec2((glyph + inside.x) / ${GLYPHS.length}.0, 1.0 - inside.y)).a;
    gl_FragColor = vec4(mix(uSky, color, ink * strength), 1.0);
    #include <colorspace_fragment>
  }
`;

/** Every glyph in one row, at four times its size on screen. */
function drawGlyphs(): CanvasTexture {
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
  const texture = new CanvasTexture(canvas);
  texture.minFilter = LinearFilter;
  texture.generateMipmaps = false;
  return texture;
}

/** Where the marks lie, in CSS pixels. The headline keeps the left side on a wide view. */
function runArea(width: number, height: number) {
  const left = width > 700 ? width * 0.44 : 12;
  return { x: left, y: 14, stepX: (width - left - 14) / COLUMNS, stepY: (height - 28) / ROWS };
}

const CODE = { success: 1, fail: 2, error: 3 };

function Sea({ runs, busy, dark }: { runs: RecentRun[]; busy: boolean; dark: boolean }) {
  const { size, viewport } = useThree();
  const swum = useRef(0);
  const uniforms = useMemo(() => ({
    uSize: { value: new Vector2() }, uCell: { value: new Vector2(CELL.x, CELL.y) },
    uRunsFrom: { value: new Vector2() }, uRunsStep: { value: new Vector2(1, 1) },
    uRatio: { value: 1 }, uTime: { value: 0 }, uSwim: { value: 0 }, uRipple: { value: 99 },
    uOrcas: { value: POD.map(() => new Vector4()) }, uBends: { value: POD.map(() => 0) },
    uGlyphs: { value: drawGlyphs() }, uRuns: { value: new DataTexture(new Uint8Array(COLUMNS * ROWS * 4), COLUMNS, ROWS) },
    uSky: { value: new Color() }, uWater: { value: new Color() }, uBody: { value: new Color() },
    uSolved: { value: new Color() }, uFailed: { value: new Color() }, uErrored: { value: new Color() }
  }), []);
  useEffect(() => () => { uniforms.uGlyphs.value.dispose(); uniforms.uRuns.value.dispose(); }, [uniforms]);

  useEffect(() => {
    const colors = dark ? DARK : LIGHT;
    uniforms.uSky.value.set(colors.sky);
    uniforms.uWater.value.set(colors.water);
    uniforms.uBody.value.set(colors.body);
    uniforms.uSolved.value.set(colors.success);
    uniforms.uFailed.value.set(colors.fail);
    uniforms.uErrored.value.set(colors.error);
  }, [dark, uniforms]);

  useEffect(() => {
    const data = uniforms.uRuns.value.image.data as Uint8Array;
    data.fill(0);
    runs.slice(0, COLUMNS * ROWS).forEach((run, i) => {
      data[((i % ROWS) * COLUMNS + (COLUMNS - 1 - Math.floor(i / ROWS))) * 4] = CODE[run.status];
    });
    uniforms.uRuns.value.needsUpdate = true;
  }, [runs, uniforms]);

  // A ring on the water for every new run, but not for the first data to arrive.
  const newest = runs[0] && runs[0].ts + runs[0].service;
  const seen = useRef(newest);
  useEffect(() => {
    if (seen.current && newest && newest !== seen.current && !calm.matches) uniforms.uRipple.value = 0;
    seen.current = newest;
  }, [newest, uniforms]);

  useFrame((_, frame) => {
    const delta = calm.matches ? 0 : Math.min(frame, 0.05);
    swum.current += delta * (busy ? 2 : 1);
    const { width, height } = size;
    uniforms.uSize.value.set(width, height);
    uniforms.uRatio.value = viewport.dpr;
    uniforms.uTime.value += delta;
    uniforms.uRipple.value += delta;
    uniforms.uSwim.value = swum.current * 3;
    const area = runArea(width, height);
    uniforms.uRunsFrom.value.set(area.x, area.y);
    uniforms.uRunsStep.value.set(area.stepX, area.stepY);

    const half = Math.min(height * 0.65, width * 0.42, 310);
    POD.forEach(({ lane, size: scale, speed, start, weave }, i) => {
      const length = half * scale;
      const span = width + length * 4;
      const x = ((start * span + swum.current * 34 * speed) % span) - length * 2;
      const wave = (Math.PI * 2) / 620;
      const sway = Math.min(height, 440) * weave;
      const y = height * lane + Math.sin(x * wave + i * 2) * sway;
      const heading = Math.atan(Math.cos(x * wave + i * 2) * sway * wave);
      uniforms.uOrcas.value[i].set(x, y, heading, length);
      uniforms.uBends.value[i] = Math.sin(x * wave + i * 2) * 0.22;
    });
  });

  return (
    <mesh frustumCulled={false}>
      <planeGeometry args={[2, 2]} />
      <shaderMaterial args={[{ uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT, depthTest: false }]} />
    </mesh>
  );
}

class Fallback extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError = () => ({ failed: true });
  // Without WebGL the plain background stays; nothing else depends on the scene.
  render = () => (this.state.failed ? null : this.props.children);
}

export default function AsciiSea({ runs, busy = false, dark }: { runs: RecentRun[]; busy?: boolean; dark: boolean }) {
  const [hovered, setHovered] = useState<RecentRun | null>(null);
  const point = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const area = runArea(box.width, box.height);
    const column = Math.floor((event.clientX - box.left - area.x) / area.stepX);
    const row = Math.floor((event.clientY - box.top - area.y) / area.stepY);
    const inside = column >= 0 && column < COLUMNS && row >= 0 && row < ROWS;
    setHovered((inside && runs[(COLUMNS - 1 - column) * ROWS + row]) || null);
  };
  return (
    <div className="absolute inset-0" aria-hidden="true" onPointerMove={point} onPointerLeave={() => setHovered(null)}>
      <Fallback>
        <Canvas dpr={[1, 2]} gl={{ antialias: false }} flat>
          <Sea runs={runs} busy={busy} dark={dark} />
        </Canvas>
      </Fallback>
      {hovered && (
        <div className="pointer-events-none absolute right-4 bottom-4 rounded-lg bg-kumo-base px-4 py-3 shadow-md ring ring-kumo-line">
          <p className="flex items-center gap-2 font-medium">
            <span className="size-2.5 rounded-full" style={{ background: OUTCOME[hovered.status].color }} />
            {challenge(hovered.service).name}
          </p>
          <p className="nums mt-0.5 text-kumo-subtle">
            {OUTCOME[hovered.status].label}
            {hovered.status === 'success' ? ` in ${seconds(hovered.latencyMs)}` : hovered.reason ? `: ${reasonText(hovered.reason).toLowerCase()}` : ''}
          </p>
          <p className="nums text-kumo-subtle">{when(hovered.ts)}</p>
        </div>
      )}
    </div>
  );
}
