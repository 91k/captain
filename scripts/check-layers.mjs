#!/usr/bin/env node
// Layer lint for src/: enforces the module standard without a dependency.
//
//   node scripts/check-layers.mjs
//
// Rules:
//   - src/core/**      may import core only
//   - a service is the folder under src/services/ that holds its index.ts
//     (src/services/recaptcha/v2/, src/services/geetest/v4/slider/); its files
//     may import core and the same service, never another service, never the
//     registry and never apps
//   - src/services/index.ts  is the registry: it may import core and every
//                       service, never apps
//   - src/apps/**      may import anything under src/
//   - a file directly under src/ belongs to no layer and is a violation
//   - utils.ts, helpers.ts, common.ts and misc.ts are banned anywhere
//   - import cycles are reported
//
// Exit code 0 when clean, 1 otherwise. Output is one line per finding.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(process.cwd(), 'src');
const BANNED = new Set(['utils.ts', 'helpers.ts', 'common.ts', 'misc.ts']);

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (entry.endsWith('.ts')) out.push(full);
  }
  return out;
}

function layerOf(file) {
  const rel = path.relative(ROOT, file).split(path.sep);
  if (rel.length === 1) return { layer: 'root', id: null };
  if (rel[0] === 'core') return { layer: 'core', id: null };
  if (rel[0] === 'services') {
    // A file directly under services/ is the registry, not a service.
    if (rel.length === 2) return { layer: 'registry', id: null };
    // The service is the nearest folder above the file that has an index.ts.
    for (let dir = path.dirname(file); dir.startsWith(path.join(ROOT, 'services', '')); dir = path.dirname(dir)) {
      if (existsSync(path.join(dir, 'index.ts'))) return { layer: 'services', id: path.relative(path.join(ROOT, 'services'), dir) };
    }
    return { layer: 'services', id: null };
  }
  if (rel[0] === 'apps') return { layer: 'apps', id: null };
  return { layer: 'unknown', id: null };
}

function importsOf(file) {
  const text = readFileSync(file, 'utf8');
  const found = new Set();
  const patterns = [/from\s+['"]([^'"]+)['"]/g, /^\s*import\s+['"]([^'"]+)['"]/gm, /import\(\s*['"]([^'"]+)['"]\s*\)/g];
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) found.add(match[1]);
  }
  return [...found];
}

const files = walk(ROOT);
const findings = [];
const graph = new Map();

for (const file of files) {
  const rel = path.relative(process.cwd(), file);
  const { layer, id } = layerOf(file);
  const base = path.basename(file);

  if (layer === 'root') findings.push(`${rel}: file sits directly under src/; it belongs in core, services or apps`);
  if (layer === 'unknown') findings.push(`${rel}: unknown layer directory`);
  if (BANNED.has(base)) findings.push(`${rel}: banned file name (${base})`);

  const edges = [];
  for (const spec of importsOf(file)) {
    if (!spec.startsWith('.')) continue; // node: and packages are unconstrained
    const target = path.resolve(path.dirname(file), spec.replace(/\.js$/, '.ts'));
    if (!target.startsWith(ROOT)) {
      findings.push(`${rel}: import escapes src/ (${spec})`);
      continue;
    }
    edges.push(target);
    if (!files.includes(target)) continue; // missing file: tsc reports it
    const to = layerOf(target);
    const toRel = path.relative(process.cwd(), target);
    if (layer === 'core' && to.layer !== 'core') {
      findings.push(`${rel}: core may not import ${to.layer} (${toRel})`);
    }
    if (layer === 'registry' && to.layer === 'apps') {
      findings.push(`${rel}: the registry may not import apps (${toRel})`);
    }
    if (layer === 'services') {
      if (to.layer === 'apps') findings.push(`${rel}: a service may not import apps (${toRel})`);
      else if (to.layer === 'registry') findings.push(`${rel}: a service may not import the registry (${toRel})`);
      else if (to.layer === 'services' && to.id !== id) {
        findings.push(`${rel}: service "${id}" may not import service "${to.id}" (${toRel})`);
      } else if (to.layer !== 'core' && to.layer !== 'services') {
        findings.push(`${rel}: a service may import core and itself only (${toRel})`);
      }
    }
  }
  graph.set(file, edges);
}

// Cycles, reported once each.
const state = new Map();
const stack = [];
const cycles = new Set();
function visit(node) {
  state.set(node, 1);
  stack.push(node);
  for (const next of graph.get(node) ?? []) {
    if (state.get(next) === 1) {
      const start = stack.indexOf(next);
      cycles.add([...stack.slice(start), next].map((f) => path.relative(ROOT, f)).join(' -> '));
    } else if (!state.has(next)) {
      visit(next);
    }
  }
  stack.pop();
  state.set(node, 2);
}
for (const file of files) if (!state.has(file)) visit(file);
for (const cycle of cycles) findings.push(`import cycle: ${cycle}`);

if (findings.length === 0) {
  process.stdout.write(`layers ok: ${files.length} files checked\n`);
  process.exit(0);
}
for (const finding of findings) process.stdout.write(finding + '\n');
process.stdout.write(`\n${findings.length} finding(s)\n`);
process.exit(1);
