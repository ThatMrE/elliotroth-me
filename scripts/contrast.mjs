#!/usr/bin/env node
/* WCAG contrast gate for the palette in assets/css/main.css.
   Normal text must clear 4.5:1. UI edges and chart bars must clear 3:1.
   Declared font sizes must resolve to at least 12px at a 16px root.

   node scripts/contrast.mjs */

import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const css = readFileSync(join(ROOT, 'assets/css/main.css'), 'utf8');
const js = readFileSync(join(ROOT, 'assets/js/render.js'), 'utf8')
  + readFileSync(join(ROOT, 'assets/js/culture.js'), 'utf8');

const fails = [];
const notes = [];

function block(selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = css.match(new RegExp(escaped + '\\s*\\{([^}]*)\\}'));
  if (!m) throw new Error('missing CSS block ' + selector);
  return m[1];
}

function hexVars(body) {
  const out = {};
  for (const line of body.split('\n')) {
    const m = line.match(/--([\w-]+)\s*:\s*(#[0-9a-fA-F]{6})\b/);
    if (m) out[m[1]] = m[2].toLowerCase();
  }
  return out;
}

function lin(c) {
  c /= 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}
function lum(hex) {
  const h = hex.replace('#', '');
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}
function contrast(a, b) {
  const L1 = lum(a), L2 = lum(b);
  return (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
}
function mix(fg, bg, amount) {
  const p = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const A = p(fg), B = p(bg);
  const c = A.map((v, i) => Math.round(v * amount + B[i] * (1 - amount)));
  return '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
}

function need(ratio, min, label) {
  const ok = ratio + 1e-6 >= min;
  const line = `${ok ? 'ok ' : 'FAIL'} ${ratio.toFixed(2)}:1  (need ${min})  ${label}`;
  notes.push(line);
  if (!ok) fails.push(line);
}

const root = hexVars(block(':root'));
const moon = { ...root, ...hexVars(block('html[data-mode="moon"]')) };
const contam = { ...root, ...hexVars(block('html[data-contaminated="true"]')) };
const moonContam = { ...moon, ...hexVars(block('html[data-mode="moon"][data-contaminated="true"]')) };

const text = ['ink', 'ink-2', 'ink-3', 'algae', 'algae-dim', 'cherry', 'amber', 'violet'];
const surfaces = ['bg', 'bg-2', 'bg-3'];

for (const [name, tok] of [['bench', root], ['moon', moon]]) {
  for (const fg of text) {
    for (const bg of surfaces) {
      need(contrast(tok[fg], tok[bg]), 4.5, `${name} --${fg} on --${bg}`);
    }
  }
  need(contrast(tok.bg, tok.algae), 4.5, `${name} pressed-control text (--bg on --algae)`);
  need(contrast(tok.line, tok.bg), 3, `${name} --line on --bg`);
  need(contrast(tok.line, tok['bg-2']), 3, `${name} --line on --bg-2`);
  need(contrast(tok.bar, tok.bg), 3, `${name} --bar on --bg`);
  need(contrast(tok.algae, tok.bg), 3, `${name} focus ring (--algae on --bg)`);
}
need(contrast(moon.line, moon['bg-3']), 3, 'moon --line on --bg-3');
need(contrast(contam.bar, root.bg), 3, 'contaminated --bar on --bg');
need(contrast(moonContam.bar, moon.bg), 3, 'moon contaminated --bar on moon --bg');
need(contrast(root['ink-3'], '#020806'), 4.5, '--ink-3 on terminal base #020806');
need(contrast(root['ink-3'], mix('#05100d', '#ffffff', 0.94)), 4.5, '--ink-3 on 94% HUD scrim over white');
need(contrast(root['ink-2'], mix('#05100d', '#ffffff', 0.86)), 4.5, '--ink-2 on 86% link-pill scrim over white');

/* ---- plates over the world ----
   Sections are read through a plate laid over a canvas that draws plants,
   blooms and spores at close to full strength. Worst case, the brightest
   thing the garden can draw sits directly behind the smallest muted label. */
const plateMatch = block(':root').match(/--plate-alpha:\s*([0-9.]+)%/);
if (!plateMatch) fails.push('missing --plate-alpha on :root');
else {
  const alpha = parseFloat(plateMatch[1]) / 100;
  for (const [name, tok] of [['bench', root], ['moon', moon]]) {
    for (const behind of ['algae', 'amber', 'ink', 'cherry']) {
      const plate = mix(tok.bg, tok[behind], alpha);
      need(contrast(tok['ink-3'], plate), 4.5, `${name} --ink-3 on plate over --${behind}`);
      need(contrast(tok['ink-2'], plate), 4.5, `${name} --ink-2 on plate over --${behind}`);
    }
  }
}

const sel = css.match(/::selection\s*\{[^}]*background:\s*(#[0-9a-fA-F]{6})/);
const moonSel = css.match(/html\[data-mode="moon"\]\s*::selection\s*\{[^}]*background:\s*(#[0-9a-fA-F]{6})/);
if (!sel || !moonSel) fails.push('missing ::selection background');
else {
  need(contrast(root.ink, sel[1]), 4.5, `selection ${sel[1]} under --ink`);
  need(contrast(moon.ink, moonSel[1]), 4.5, `moon selection ${moonSel[1]} under moon --ink`);
}

/* ---------- type floor ---------------------------------------------- */

const rootBody = block(':root');
const rem = {};
for (const m of rootBody.matchAll(/--([\w-]+)\s*:\s*([0-9.]+)rem/g)) {
  rem[m[1]] = parseFloat(m[2]) * 16;
}

function minPx(value) {
  const v = value.trim();
  const varMatch = v.match(/^var\(--([\w-]+)\)$/);
  if (varMatch) {
    if (!(varMatch[1] in rem)) throw new Error('font-size uses unknown ' + v);
    return rem[varMatch[1]];
  }
  const lengths = [];
  for (const m of v.matchAll(/([0-9.]+)(px|rem)/g)) {
    lengths.push(m[2] === 'px' ? parseFloat(m[1]) : parseFloat(m[1]) * 16);
  }
  if (!lengths.length) throw new Error('unparsed font-size: ' + v);
  return Math.min(...lengths);
}

for (const m of css.matchAll(/font-size:\s*([^;]+);/g)) {
  const px = minPx(m[1]);
  if (px < 12 - 0.01) fails.push(`font-size ${m[1].trim()} resolves to ${px.toFixed(2)}px`);
}
for (const m of js.matchAll(/font-size:\s*([^;'"]+)/g)) {
  const raw = m[1].trim();
  if (raw.startsWith('var(')) continue;
  const px = minPx(raw);
  if (px < 12 - 0.01) fails.push(`JS font-size ${raw} resolves to ${px.toFixed(2)}px`);
}

const interesting = notes.filter((n) => /ink-3|line on|--bar |pressed|scrim|selection|contaminated|plate/.test(n));
console.log(interesting.join('\n'));
console.log(`\n${notes.length} ratios checked, type floor 12px.`);
if (fails.length) {
  console.error('\n' + fails.join('\n'));
  console.error(`\n✗ ${fails.length} contrast or type failure(s)`);
  process.exit(1);
}
console.log('✓ palette and type floor pass WCAG AA');
