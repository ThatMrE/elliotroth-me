#!/usr/bin/env node
/* Schema gate for /data. The curator agent must pass this before anything
   reaches the site. Run: node scripts/validate.mjs */
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const errors = [];
const warnings = [];

const isUrl = (v) => typeof v === 'string' && /^https?:\/\/[^\s"'<>]+$/i.test(v);
const isStr = (v) => typeof v === 'string' && v.trim().length > 0;
const isYear = (v) => Number.isInteger(v) && v >= 1990 && v <= new Date().getFullYear() + 1;
const isMonth = (v) => typeof v === 'string' && /^\d{4}(-\d{2})?$/.test(v);

function load(name) {
  const p = join(ROOT, 'data', `${name}.json`);
  if (!existsSync(p)) { errors.push(`data/${name}.json is missing`); return null; }
  try { return JSON.parse(readFileSync(p, 'utf8')); }
  catch (e) { errors.push(`data/${name}.json is not valid JSON: ${e.message}`); return null; }
}

function eachRecord(name, arr, fn) {
  if (!Array.isArray(arr)) { errors.push(`data/${name}.json must be an array`); return; }
  const seen = new Set();
  arr.forEach((rec, i) => {
    const where = `data/${name}.json[${i}]`;
    if (rec == null || typeof rec !== 'object') { errors.push(`${where} is not an object`); return; }
    if (rec.id !== undefined) {
      if (!isStr(rec.id)) errors.push(`${where} has an empty id`);
      else if (seen.has(rec.id)) errors.push(`${where} duplicates id "${rec.id}"`);
      else seen.add(rec.id);
    }
    /* needsCheck marks a record whose URL has not been fetched and confirmed,
       or one a link check found broken. The curator clears it. */
    if (rec.needsCheck !== undefined && typeof rec.needsCheck !== 'boolean') {
      errors.push(`${where} "needsCheck" must be a boolean`);
    }
    if (rec.url !== undefined && rec.url !== null && !isUrl(rec.url)) {
      errors.push(`${where} url is not a plain http(s) URL: ${JSON.stringify(rec.url)}`);
    }
    fn(rec, where);
  });
}

/* ---- profile ---- */
const profile = load('profile');
if (profile) {
  for (const k of ['name', 'objective', 'strapline', 'longBio']) {
    if (!isStr(profile[k])) errors.push(`data/profile.json: "${k}" must be a non-empty string`);
  }
  if (!Array.isArray(profile.links)) errors.push('data/profile.json: "links" must be an array');
  else profile.links.forEach((l, i) => {
    if (!isStr(l.label)) errors.push(`data/profile.json links[${i}] needs a label`);
    if (!isUrl(l.url)) errors.push(`data/profile.json links[${i}] needs an http(s) url`);
  });
  if (!Array.isArray(profile.genotype)) errors.push('data/profile.json: "genotype" must be an array');
  else profile.genotype.forEach((g, i) => {
    if (!isStr(g.trait)) errors.push(`data/profile.json genotype[${i}] needs a trait`);
    if (!['wet', 'hard', 'soft'].includes(g.class)) {
      errors.push(`data/profile.json genotype[${i}] class must be wet | hard | soft`);
    }
  });
}

/* ---- work ---- */
eachRecord('work', load('work'), (r, where) => {
  for (const k of ['id', 'org', 'role', 'kind', 'tagline']) {
    if (!isStr(r[k])) errors.push(`${where} needs a non-empty "${k}"`);
  }
  if (!isMonth(r.start)) errors.push(`${where} start must be YYYY or YYYY-MM`);
  if (r.end !== null && r.end !== undefined && !isMonth(r.end)) {
    errors.push(`${where} end must be YYYY, YYYY-MM or null`);
  }
  if (typeof r.current !== 'boolean') errors.push(`${where} needs a boolean "current"`);
  if (r.current && r.end) warnings.push(`${where} is marked current but has an end date`);
  if (!Array.isArray(r.highlights)) errors.push(`${where} needs a "highlights" array`);
  /* Impact drives the y axis of the chart, so it must be a real number on a
     fixed scale, and the reasoning must travel with it. */
  /* A role may go unscored: it is then listed but left off the chart. A score
     that is given must be real, and must say what earned it. */
  if (r.impact !== undefined && r.impact !== null) {
    if (!Number.isFinite(r.impact) || r.impact < 0 || r.impact > 100) {
      errors.push(`${where} "impact" must be a score between 0 and 100, or left out`);
    }
    if (!isStr(r.impactNote)) errors.push(`${where} has an "impact" score, so it needs an "impactNote" saying what earns it`);
  } else if (r.impactNote !== undefined && r.impactNote !== null) {
    errors.push(`${where} has an "impactNote" but no "impact" score`);
  }
  /* Optional: a logo file under assets/logos/, painted monochrome via CSS mask. */
  if (r.logo !== undefined && r.logo !== null && !/^assets\/logos\/[\w.-]+$/.test(r.logo)) {
    errors.push(`${where} logo must be a path like "assets/logos/name.svg"`);
  }
});

/* ---- press ---- */
const PRESS_TYPES = ['article', 'podcast', 'video', 'profile', 'paper', 'talk'];
eachRecord('press', load('press'), (r, where) => {
  for (const k of ['id', 'title', 'outlet']) {
    if (!isStr(r[k])) errors.push(`${where} needs a non-empty "${k}"`);
  }
  if (!isUrl(r.url)) errors.push(`${where} needs a working http(s) url — press items without a link do not belong here`);
  if (!isYear(r.year)) errors.push(`${where} year must be an integer between 1990 and next year`);
  if (!PRESS_TYPES.includes(r.type)) errors.push(`${where} type must be one of: ${PRESS_TYPES.join(', ')}`);
  if (r.new !== undefined && typeof r.new !== 'boolean') errors.push(`${where} "new" must be a boolean`);
});

/* ---- awards ---- */
eachRecord('awards', load('awards'), (r, where) => {
  if (!isStr(r.id)) errors.push(`${where} needs an id`);
  if (!isStr(r.title)) errors.push(`${where} needs a title`);
  if (!isYear(r.year)) errors.push(`${where} needs a plausible year`);
});

/* ---- talks / teaching / writing / artifacts / communities ---- */
eachRecord('talks', load('talks'), (r, where) => {
  if (!isStr(r.id)) errors.push(`${where} needs an id`);
  if (!isStr(r.title)) errors.push(`${where} needs a title`);
  if (r.year !== null && r.year !== undefined && !isYear(r.year)) errors.push(`${where} year is implausible`);
});
eachRecord('teaching', load('teaching'), (r, where) => {
  if (!isStr(r.id)) errors.push(`${where} needs an id`);
  if (!isStr(r.title)) errors.push(`${where} needs a title`);
  if (!isStr(r.role)) errors.push(`${where} needs a role`);
});
eachRecord('writing', load('writing'), (r, where) => {
  if (!isStr(r.title)) errors.push(`${where} needs a title`);
  if (!isUrl(r.url)) errors.push(`${where} needs a url`);
});
eachRecord('artifacts', load('artifacts'), (r, where) => {
  if (!isStr(r.name)) errors.push(`${where} needs a name`);
  if (!isStr(r.blurb)) errors.push(`${where} needs a blurb`);
  if (!['wet', 'hard', 'soft', 'infra'].includes(r.class)) {
    errors.push(`${where} class must be wet | hard | soft | infra`);
  }
});
eachRecord('communities', load('communities'), (r, where) => {
  if (!isStr(r.name)) errors.push(`${where} needs a name`);
});

/* ---- workbench (things built with Claude) ---- */
const WB_KINDS = ['tool', 'playbook', 'research', 'toy', 'site'];
eachRecord('workbench', load('workbench'), (r, where) => {
  if (!isStr(r.id)) errors.push(`${where} needs an id`);
  if (!isStr(r.name)) errors.push(`${where} needs a name`);
  if (!isStr(r.blurb)) errors.push(`${where} needs a blurb`);
  if (!WB_KINDS.includes(r.kind)) errors.push(`${where} kind must be one of: ${WB_KINDS.join(', ')}`);
  if (!['public', 'private'].includes(r.visibility)) {
    errors.push(`${where} visibility must be "public" or "private" — it decides whether the link is rendered at all`);
  }
  if (r.visibility === 'public' && !isUrl(r.url)) {
    errors.push(`${where} is marked public but has no url`);
  }
  if (!isYear(r.year)) errors.push(`${where} needs a plausible year`);
});

/* ---- timeline: dated events, and the eras the background is staged in ----
   Events are the chronology under "impact": things that happened that are not
   themselves a role (those live in data/work.json and are not repeated here).
   Eras are not shown as headings anywhere. They tell succession.js which year
   the world behind the page turns from one form to the next, so `stage` is a
   fixed vocabulary and the years have to run in order. */
const STAGES = ['microbe', 'mycelium', 'seed', 'plant', 'forest'];
const timeline = load('timeline');
if (timeline) {
  if (!Array.isArray(timeline.eras) || !timeline.eras.length) {
    errors.push('data/timeline.json: "eras" must be a non-empty array');
  } else {
    let prev = null, prevStage = -1;
    const seenEra = new Set();
    timeline.eras.forEach((e, i) => {
      const where = `data/timeline.json eras[${i}]`;
      for (const k of ['id', 'name']) {
        if (!isStr(e[k])) errors.push(`${where} needs a non-empty "${k}"`);
      }
      if (seenEra.has(e.id)) errors.push(`${where} duplicates id "${e.id}"`);
      seenEra.add(e.id);
      if (!STAGES.includes(e.stage)) errors.push(`${where} stage must be one of: ${STAGES.join(', ')}`);
      else if (STAGES.indexOf(e.stage) <= prevStage) errors.push(`${where} stages must run in order: ${STAGES.join(' → ')}`);
      else prevStage = STAGES.indexOf(e.stage);
      if (!isMonth(e.from)) errors.push(`${where} from must be YYYY or YYYY-MM`);
      else if (prev !== null && String(e.from) <= String(prev)) errors.push(`${where} starts before the era above it ends`);
      else prev = e.from;
    });
  }
  if (!Array.isArray(timeline.events)) {
    errors.push('data/timeline.json: "events" must be an array');
  } else {
    const seenEv = new Set();
    const roleIds = new Set((load('work') || []).map((r) => r.id));
    timeline.events.forEach((e, i) => {
      const where = `data/timeline.json events[${i}]`;
      if (!isStr(e.id)) errors.push(`${where} needs an id`);
      else if (seenEv.has(e.id)) errors.push(`${where} duplicates id "${e.id}"`);
      else seenEv.add(e.id);
      if (typeof e.date !== 'string' || !/^\d{4}(-\d{2}){0,2}$/.test(e.date)) {
        errors.push(`${where} date must be YYYY, YYYY-MM or YYYY-MM-DD`);
      } else if (+e.date.slice(0, 4) > new Date().getFullYear()) {
        errors.push(`${where} is dated in the future`);
      }
      if (!isStr(e.title)) errors.push(`${where} needs a title`);
      if (e.detail !== undefined && !isStr(e.detail)) errors.push(`${where} "detail" must be a non-empty string when present`);
      /* `label` is what is shown when the source dates something by season
         ("Fall 2025") — `date` still has to say where it sorts. */
      if (e.label !== undefined && !isStr(e.label)) errors.push(`${where} "label" must be a non-empty string when present`);
      /* A dated claim about a person needs somewhere to check it. */
      if (!isUrl(e.url)) errors.push(`${where} needs a source url — an undated or unsourced event does not belong here`);
      if (e.needsCheck !== undefined && typeof e.needsCheck !== 'boolean') errors.push(`${where} "needsCheck" must be a boolean`);
      if (e.role !== undefined && !roleIds.has(e.role)) errors.push(`${where} role "${e.role}" is not an id in data/work.json`);
    });
  }
}

/* ---- changelog ---- */
const log = load('changelog');
if (log) {
  if (!Array.isArray(log.entries)) errors.push('data/changelog.json: "entries" must be an array');
  else log.entries.forEach((e, i) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date || '')) errors.push(`changelog entries[${i}] date must be YYYY-MM-DD`);
    if (!isStr(e.summary)) errors.push(`changelog entries[${i}] needs a summary`);
  });
}

/* ---- cross-file: the same link should not be filed twice ---- */
const norm = (u) => u.replace(/#.*$/, '').replace(/\/+$/, '').toLowerCase();
const urlHome = new Map();
for (const name of ['press', 'writing', 'awards', 'talks', 'artifacts', 'workbench', 'communities', 'teaching']) {
  const arr = load(name);
  if (!Array.isArray(arr)) continue;
  for (const r of arr) {
    if (!isUrl(r.url)) continue;
    const key = norm(r.url);
    const label = `${name}:${r.id || r.name || r.title}`;
    const prior = urlHome.get(key);
    if (prior) {
      /* Cross-collection reuse is fine (an award page is often also press).
         The same link twice inside one collection is a duplicate. */
      if (prior.split(':')[0] === name) errors.push(`duplicate URL inside ${name}: ${r.url} (already at ${prior})`);
    } else {
      urlHome.set(key, label);
    }
  }
}

/* ---- the one fact duplicated outside /data ----
   Crawlers do not run JavaScript, so the JSON-LD Person block must be static in
   index.html rather than rendered from profile.json. Check it has not drifted. */
try {
  const page = readFileSync(join(ROOT, 'index.html'), 'utf8');
  const m = /<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/i.exec(page);
  if (!m) {
    errors.push('index.html has no JSON-LD Person block — crawlers cannot tie the site to a profile');
  } else {
    const ld = JSON.parse(m[1]);
    const p = load('profile');
    if (p && ld.name !== p.name) errors.push(`JSON-LD name "${ld.name}" does not match profile.json "${p.name}"`);
    if (p && ld.description !== p.strapline) errors.push('JSON-LD description has drifted from profile.json strapline');
    if (p) {
      for (const l of p.links || []) {
        if (/linkedin|x\.com|substack|medium/.test(l.url) && !(ld.sameAs || []).includes(l.url)) {
          warnings.push(`profile link ${l.url} is not in the JSON-LD sameAs list`);
        }
      }
    }
  }
} catch (e) {
  errors.push('JSON-LD block in index.html is not valid JSON: ' + e.message);
}

for (const w of warnings) console.warn(`warn  ${w}`);
if (errors.length) {
  console.error(`\n✗ ${errors.length} problem${errors.length === 1 ? '' : 's'} in /data:\n`);
  for (const e of errors) console.error(`  • ${e}`);
  console.error('\nFix these before the culture gets passaged.\n');
  process.exit(1);
}
console.log(`✓ /data validates${warnings.length ? ` (${warnings.length} warning${warnings.length === 1 ? '' : 's'})` : ''}`);
