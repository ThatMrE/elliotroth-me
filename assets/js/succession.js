/* succession.js — the dish, seen from the side, over the years.

   A backdrop, not a section. Scroll is time: the camera starts top-down
   over the culture, tilts until the agar is ground, and by the foot of the
   page the stages in data/timeline.json have played out on it — microbe,
   mycelium, seed, plant, forest. Each one makes the next possible. The
   page's own headings do not change and none of this is announced.

   What grows is the corpus, not decoration:

     a plant        is a role in data/work.json — planted the month it
                    began, as tall as its impact score, dormant once it ended
     anything amber is an award in data/awards.json
     a spore        is a press item in data/press.json, leaving the plant
     the tree line  is data/communities.json

   Everything is generated once from a seeded PRNG and then *revealed* by
   the clock, never simulated forward — so scrolling back up un-grows it,
   and the same year always looks the same.

   None of this is content. It can all fail and the page still reads. */
(function (global) {
  'use strict';

  var TAU = Math.PI * 2;
  var STAGES = ['microbe', 'mycelium', 'seed', 'plant', 'forest'];
  var WORLD = 1.9;                  // world width, in viewports, at the near layer
  var TILT_MAX = 72 * Math.PI / 180;
  var PLANE_W = 3.6, PLANE_H = 2.3; // ground plane, in viewports, when fully tilted
  var TILES = 7;
  var TILT_FLOOR = 0.5;             // how far the camera has tipped by the time the first cell lands                    // dish tiles across the plane when fully tilted

  var els = {};
  var gctx = null, pctx = null;     // garden canvas, ground-plane canvas
  var W = 0, H = 0, DPR = 1, PW = 0, PH = 0;
  var reduced = false, running = false, calm = false, raf = null, ready = false;

  var NOW = (function () { var d = new Date(); return d.getFullYear() + d.getMonth() / 12 + (d.getDate() - 1) / 365; })();
  var T0 = 2011.4;                  // bare ground, before anything lands
  var eras = [];                    // { id, stage, name, from }
  var orgs = [];                    // drawn back to front
  var motes = [], flies = [];

  /* targets come from scroll; shown values ease towards them */
  var target = { year: T0, tilt: 0, drift: 0 };
  var shown = { year: T0, tilt: 0, drift: 0 };
  var override = null;              // a year forced by the impact scrubber
  var runFrom = 0, runTo = 1;        // document y between which the years play out
  var tiltEnd = 0, driftFrom = 0, driftTo = 1;
  var LEAD = 0.05;                  // share of that run spent on bare ground, before anything lands
  var horizon = 0, cam = 0, pointerX = 0;
  var lastStage = null, lastTick = '';
  var clock = 0, lastT = 0;
  var pal = {};
  /* How much the device can take. Starts at full and only ever steps down:
     1 halves the pixels in both canvases, 2 also draws every other frame.
     A phone that keeps up never notices; one that cannot gets a lighter
     world instead of a stuttering one. */
  var quality = 0, slow = 0, frames = 0, odd = false;

  /* ---------- small maths ---------- */

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function smooth(a, b, v) { var t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  function easeOut(t) { t = clamp(t, 0, 1); return 1 - Math.pow(1 - t, 3); }
  function hash(str) {
    var h = 2166136261 >>> 0;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function rng(seed) {                 /* mulberry32 */
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function decimal(v, isEnd) {
    if (v == null || v === '') return null;
    var q = String(v).split('-');
    if (q[1]) return +q[0] + (+q[1] - 1) / 12 + (q[2] ? (+q[2] - 1) / 365 : 0);
    return isEnd ? +q[0] + 11 / 12 : +q[0];
  }

  /* ---------- palette ---------- */

  function parseColor(str, fallback) {
    var s = String(str || '').trim();
    var m = /^#([0-9a-f]{6})$/i.exec(s);
    if (m) { var v = parseInt(m[1], 16); return [(v >> 16) & 255, (v >> 8) & 255, v & 255]; }
    m = /rgba?\(([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/.exec(s);
    return m ? [+m[1], +m[2], +m[3]] : fallback;
  }
  function mix(a, b, t) { return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]; }
  function css(c, a) {
    return 'rgba(' + (c[0] | 0) + ',' + (c[1] | 0) + ',' + (c[2] | 0) + ',' + (a == null ? 1 : a) + ')';
  }

  var BINS = 6;
  function buildPalette() {
    var cs = getComputedStyle(document.documentElement);
    var get = function (name, fb) { return parseColor(cs.getPropertyValue(name), fb); };
    pal.bg = get('--bg', [5, 16, 13]);
    pal.accent = get('--accent', [61, 239, 164]);
    pal.algae = get('--algae', [61, 239, 164]);
    pal.dim = get('--algae-dim', [31, 169, 116]);
    pal.amber = get('--amber', [255, 196, 107]);
    pal.cherry = get('--cherry', [255, 95, 162]);
    pal.ink = get('--ink', [223, 243, 233]);
    pal.ink2 = get('--ink-2', [143, 179, 164]);
    pal.ink3 = get('--ink-3', [108, 149, 134]);
    pal.moon = document.documentElement.dataset.mode === 'moon';
    pal.sick = document.documentElement.dataset.contaminated === 'true';
    var live = pal.sick ? mix(pal.algae, pal.cherry, 0.55) : pal.algae;
    var liveDim = pal.sick ? mix(pal.dim, pal.cherry, 0.4) : pal.dim;
    /* Distance washes everything towards the background, the way air does. */
    pal.bin = [];
    for (var b = 0; b < BINS; b++) {
      var k = 0.3 + 0.7 * (b / (BINS - 1));
      pal.bin.push({
        hi: css(mix(pal.bg, live, k)),
        mid: css(mix(pal.bg, liveDim, k)),
        wood: css(mix(pal.bg, mix(liveDim, pal.bg, 0.52), k)),
        rest: css(mix(pal.bg, mix(pal.ink3, liveDim, 0.35), k * 0.95)),
        leaf: css(mix(pal.bg, mix(liveDim, live, 0.45), k)),
        thread: css(mix(pal.bg, mix(live, pal.ink, 0.72), Math.min(1, k + 0.1))),
        bloom: css(mix(pal.bg, pal.amber, Math.min(1, k + 0.12))),
        spore: css(mix(pal.bg, pal.ink, k))
      });
    }
  }

  /* ---------- the world's clock ---------- */

  /* 0 microbe · 1 mycelium · 2 seed · 3 plant · 4 forest. Each era starts at
     its stage and has become the next by the time it ends. */
  function complexity(year) {
    if (!eras.length) return clamp((year - 2012) / 3.2, 0, 4.6);
    if (year <= eras[0].from) return STAGES.indexOf(eras[0].stage);
    for (var i = 0; i < eras.length; i++) {
      var e = eras[i], s = STAGES.indexOf(e.stage), last = i === eras.length - 1;
      var to = last ? Math.max(e.from + 0.5, NOW) : eras[i + 1].from;
      if (year < to || last) {
        var next = last ? s + 0.6 : STAGES.indexOf(eras[i + 1].stage);
        return lerp(s, next, clamp((year - e.from) / (to - e.from), 0, 1));
      }
    }
    return 4;
  }
  /* The inverse: the year at which the world reaches a given form. Scroll is
     mapped to form, not to the calendar, so a two-year stage gets as much of
     the page as a four-year one. */
  function yearAt(c) {
    if (!eras.length) return 2012 + c * 3.2;
    for (var i = 0; i < eras.length; i++) {
      var e = eras[i], s = STAGES.indexOf(e.stage), last = i === eras.length - 1;
      var to = last ? Math.max(e.from + 0.5, NOW) : eras[i + 1].from;
      var next = last ? s + 0.6 : STAGES.indexOf(eras[i + 1].stage);
      if (c <= next || last) return lerp(e.from, to, clamp((c - s) / (next - s), 0, 1));
    }
    return NOW;
  }
  function eraAt(year) {
    var cur = null;
    for (var i = 0; i < eras.length; i++) if (year >= eras[i].from) cur = eras[i];
    return cur;
  }

  /* ---------- growing things ----------
     A plant is a handful of strands. A strand is a polyline in plant space:
     x across, y up, one unit tall. `born` is the form at which it starts to
     extend, so the same plant is a hooked seedling at 2.4 and a tree at 4.5. */

  function strand(pts, o) {
    var len = 0, n = pts.length / 2;
    for (var i = 1; i < n; i++) {
      len += Math.sqrt(Math.pow(pts[i * 2] - pts[i * 2 - 2], 2) + Math.pow(pts[i * 2 + 1] - pts[i * 2 - 1], 2));
    }
    return {
      pts: pts, n: n, len: len,
      w: o.w, parent: o.parent == null ? -1 : o.parent, at: o.at || 0,
      born: o.born || 0, tip: o.tip || null, leaves: o.leaves || [], crown: o.crown || null
    };
  }
  function curve(x0, y0, ang, len, bend, n, curl) {
    /* March from (x0,y0) at `ang` (0 = straight up), turning as we go. */
    var pts = [x0, y0], x = x0, y = y0, a = ang, step = len / (n - 1);
    for (var i = 1; i < n; i++) {
      var t = i / (n - 1);
      a += bend / (n - 1) + (curl ? curl * t * t : 0);
      x += Math.sin(a) * step; y += Math.cos(a) * step;
      pts.push(x, y);
    }
    return pts;
  }
  function leavesAlong(r, from, to, count, size) {
    var out = [];
    for (var i = 0; i < count; i++) {
      out.push({ s: lerp(from, to, (i + 0.5) / count), side: i % 2 ? 1 : -1, size: size * (0.7 + 0.6 * r()), a: 0.7 + 0.5 * r() });
    }
    return out;
  }
  function crown(r, n, spread, size) {
    var out = [];
    for (var i = 0; i < n; i++) {
      var a = r() * TAU, d = spread * Math.sqrt(r());
      out.push({ x: Math.cos(a) * d, y: Math.sin(a) * d * 0.75 + spread * 0.15, r: size * (0.65 + 0.7 * r()) });
    }
    return out;
  }
  function pointOn(s, t) {
    var f = clamp(t, 0, 1) * (s.n - 1), i = Math.min(s.n - 2, f | 0), u = f - i;
    return [lerp(s.pts[i * 2], s.pts[i * 2 + 2], u), lerp(s.pts[i * 2 + 1], s.pts[i * 2 + 3], u)];
  }
  function angleOn(s, t) {
    var f = clamp(t, 0, 1) * (s.n - 1), i = Math.min(s.n - 2, f | 0);
    return Math.atan2(s.pts[i * 2 + 2] - s.pts[i * 2], s.pts[i * 2 + 3] - s.pts[i * 2 + 1]);
  }

  /* venture — a trunk that branches, and branches again */
  function growArbor(r, rich) {
    var out = [], lean = (r() - 0.5) * 0.2;
    out.push(strand(curve(0, 0, lean, 1, -lean * 1.4, 18), {
      w: 1, tip: 'head', leaves: leavesAlong(r, 0.5, 0.96, 4, 0.09), crown: crown(r, 4, 0.1, 0.085)
    }));
    var limbs = 4 + Math.round(rich * 5), side = r() < 0.5 ? 1 : -1;
    for (var i = 0; i < limbs; i++) {
      var at = 0.26 + 0.6 * (i + r() * 0.6) / limbs;
      var p = pointOn(out[0], at), a0 = angleOn(out[0], at);
      var ang = a0 + side * (0.6 + r() * 0.5);
      var len = (0.22 + 0.26 * r()) * (1.15 - at * 0.55);
      var idx = out.length;
      out.push(strand(curve(p[0], p[1], ang, len, -side * (0.45 + r() * 0.5), 10), {
        w: 0.5, parent: 0, at: at, born: 3.05 + 0.7 * (i / limbs) + r() * 0.15, tip: 'head',
        leaves: leavesAlong(r, 0.3, 0.98, 3 + (r() * 3 | 0), 0.08), crown: crown(r, 4, 0.085, 0.075)
      }));
      if (rich > 0.3 && r() < 0.5 + rich * 0.4) {
        var bt = 0.4 + r() * 0.35, bp = pointOn(out[idx], bt), ba = angleOn(out[idx], bt);
        out.push(strand(curve(bp[0], bp[1], ba - side * (0.5 + r() * 0.4), len * (0.5 + r() * 0.2), side * 0.5, 7), {
          w: 0.3, parent: idx, at: bt, born: 3.7 + r() * 0.5, tip: 'head',
          leaves: leavesAlong(r, 0.3, 0.95, 2 + (r() * 2 | 0), 0.065), crown: crown(r, 3, 0.07, 0.065)
        }));
      }
      side = -side;
    }
    return out;
  }

  /* nonprofit — fronds from one crown, the way a fern shares a root */
  function growFern(r, rich) {
    var out = [], fronds = 5 + Math.round(rich * 4), mid = fronds >> 1;
    for (var i = 0; i < fronds; i++) {
      var t = i / (fronds - 1);
      var ang = lerp(-0.95, 0.95, t) + (r() - 0.5) * 0.2;
      var len = 0.7 + 0.36 * (1 - Math.abs(t - 0.5) * 1.5) + r() * 0.08;
      out.push(strand(curve(0, 0, ang * 0.55, len, ang * 1.15, 14), {
        w: 0.55, born: i === mid ? 0 : 2.95 + r() * 0.9,
        leaves: leavesAlong(r, 0.2, 0.97, 10, 0.075)
      }));
    }
    /* the straight one comes up first */
    var first = out.splice(mid, 1)[0]; out.unshift(first);
    return out;
  }

  /* role — a tuft of blades */
  function growReed(r, rich) {
    var out = [], blades = 3 + Math.round(rich * 4);
    for (var i = 0; i < blades; i++) {
      var ang = i === 0 ? (r() - 0.5) * 0.15 : (r() - 0.5) * 0.8;
      out.push(strand(curve((r() - 0.5) * 0.06, 0, ang, (i === 0 ? 1 : 0.6 + r() * 0.36), ang * 0.9, 10), {
        w: 0.5, born: i === 0 ? 0 : 2.9 + r() * 1, tip: i % 2 ? null : 'head',
        leaves: i % 2 ? leavesAlong(r, 0.3, 0.8, 2, 0.11) : []
      }));
    }
    return out;
  }

  /* fellowship — stalks that end in a fiddlehead */
  function growFiddle(r, rich) {
    var out = [], stalks = 2 + Math.round(rich * 3);
    for (var i = 0; i < stalks; i++) {
      var side = i % 2 ? 1 : -1, ang = side * (0.06 + r() * 0.22);
      out.push(strand(curve((r() - 0.5) * 0.05, 0, ang, (i === 0 ? 1.25 : 0.9 + r() * 0.3), side * 0.35, 20, side * 7.5), {
        w: 0.6, born: i === 0 ? 0 : 2.95 + r() * 0.9,
        leaves: leavesAlong(r, 0.18, 0.6, 5, 0.09)
      }));
    }
    return out;
  }

  /* service — one stalk, an umbel of rays */
  function growUmbel(r, rich) {
    var out = [], lean = (r() - 0.5) * 0.2;
    out.push(strand(curve(0, 0, lean, 0.76, -lean, 12), { w: 0.75, leaves: leavesAlong(r, 0.2, 0.6, 3, 0.11) }));
    var top = pointOn(out[0], 1), rays = 7 + Math.round(rich * 5);
    for (var i = 0; i < rays; i++) {
      var ang = lerp(-1.25, 1.25, i / (rays - 1)) + (r() - 0.5) * 0.1;
      out.push(strand(curve(top[0], top[1], ang, 0.24 + r() * 0.06, -ang * 0.25, 5), {
        w: 0.28, parent: 0, at: 1, born: 3.2 + r() * 0.6, tip: 'head'
      }));
    }
    return out;
  }

  /* the tree line — two silhouettes, so it does not read as one tree repeated */
  function growBroadleaf(r) {
    var out = [], lean = (r() - 0.5) * 0.16;
    out.push(strand(curve(0, 0, lean, 1, -lean, 12), { w: 1, tip: 'head', crown: crown(r, 5, 0.16, 0.13) }));
    var limbs = 3 + (r() * 3 | 0), side = r() < 0.5 ? 1 : -1;
    for (var i = 0; i < limbs; i++) {
      var at = 0.42 + 0.45 * (i + r() * 0.5) / limbs, p = pointOn(out[0], at);
      out.push(strand(curve(p[0], p[1], side * (0.7 + r() * 0.4), 0.26 + r() * 0.18, -side * 0.6, 7), {
        w: 0.45, parent: 0, at: at, born: 3.2 + r() * 0.6, tip: 'head', crown: crown(r, 4, 0.13, 0.11)
      }));
      side = -side;
    }
    return out;
  }
  function growConifer(r) {
    var out = [];
    out.push(strand(curve(0, 0, (r() - 0.5) * 0.06, 1.15, 0, 12), { w: 0.9 }));
    var tiers = 6 + (r() * 3 | 0);
    for (var i = 0; i < tiers; i++) {
      var at = 0.2 + 0.76 * (i / tiers), p = pointOn(out[0], at), reach = 0.3 * (1.05 - at) + 0.03;
      for (var sd = -1; sd <= 1; sd += 2) {
        out.push(strand(curve(p[0], p[1], sd * 1.35, reach * (0.85 + r() * 0.3), sd * 0.55, 6), {
          w: 0.36, parent: 0, at: at, born: 3.1 + 0.9 * (i / tiers), leaves: leavesAlong(r, 0.25, 1, 4, 0.045)
        }));
      }
    }
    return out;
  }

  var GROW = { venture: growArbor, nonprofit: growFern, role: growReed, fellowship: growFiddle, service: growUmbel };

  /* Mycelium: tips walk outward over the ground, wander, and split. Breadth
     first, so the birth order of a segment is its distance from the colony
     and the whole network can be revealed by one number. A tip that runs
     into another thread fuses with it and stops — which is what real hyphae
     do, and what keeps the mat a net instead of a solid. Offsets are in
     (world-x, depth) around the organism; depth is stretched because the
     ground is seen at a slant. */
  var DEPTH_STRETCH = 4.6;
  function growHyphae(r, rich) {
    var segs = [], tips = [], first = 5 + Math.round(rich * 4), limit = 70 + Math.round(rich * 230), deepest = 1;
    var STEP = 0.0085, cell = STEP * 0.75, taken = {}, ids = 0;
    function key(u, d) { return Math.round(u / cell) + ':' + Math.round(d / DEPTH_STRETCH / cell); }
    for (var i = 0; i < first; i++) {
      tips.push({ id: ++ids, u: 0, d: 0, a: (i / first) * TAU + r() * 0.6, t: 0, order: 0, age: 0, life: 8 + rich * 13 + r() * 5 });
    }
    while (tips.length && segs.length / 6 < limit) {
      var tp = tips.shift(), L = STEP * (0.75 + 0.5 * r());
      tp.a += (r() - 0.5) * 0.7;
      var u1 = tp.u + Math.cos(tp.a) * L, d1 = tp.d + Math.sin(tp.a) * L * DEPTH_STRETCH;
      var k = key(u1, d1), hit = taken[k];
      segs.push(tp.u, tp.d, u1, d1, tp.t, tp.order);
      if (tp.t + 1 > deepest) deepest = tp.t + 1;
      if (hit && hit !== tp.id && tp.t > 1) continue;        /* fused: the join is drawn, the tip is done */
      taken[k] = tp.id;
      tp.u = u1; tp.d = d1; tp.t += 1; tp.life -= 1; tp.age += 1;
      if (tp.life <= 0) continue;
      tips.push(tp);
      if (tp.order < 3 && tp.age > 2 && r() < 0.2 * Math.pow(0.85, tp.order)) {
        tp.age = 0;
        tips.push({ id: ++ids, u: u1, d: d1, a: tp.a + (r() < 0.5 ? -1 : 1) * (0.9 + r() * 0.5), t: tp.t, order: tp.order + 1, age: 0, life: tp.life * (0.5 + r() * 0.35) });
      }
    }
    for (var q = 4; q < segs.length; q += 6) segs[q] /= deepest;
    return segs;
  }

  function organism(id, opts) {
    var r = rng(hash(id));
    var rich = clamp(opts.impact / 100, 0, 1);
    var o = {
      id: id, label: opts.label || '', planted: !!opts.planted,
      birth: opts.birth, death: opts.death, life: opts.life,
      impact: opts.impact, hMax: opts.hMax, uf: opts.uf, d: opts.d,
      ph: r() * TAU, lag: r() * 0.22, seed: r(),
      cells: 6 + Math.round(opts.impact / 7) + (r() * 3 | 0),
      strands: (opts.grow || GROW[opts.kind] || growReed)(r, rich),
      hyphae: growHyphae(r, opts.planted ? rich : rich * 0.3),
      caps: [], links: [], blooms: [], spores: []
    };
    var caps = opts.planted ? 1 + Math.round(rich * 3) : (r() < 0.35 ? 1 : 0);
    for (var i = 0; i < caps; i++) {
      o.caps.push({ du: (r() - 0.5) * 0.03, dd: (r() - 0.5) * 0.09, size: 0.6 + r() * 0.7, at: 1.3 + r() * 0.55 });
    }
    return o;
  }

  /* ---------- from data to a forest ---------- */

  function build(data) {
    var work = (data && data.work) || [];
    var tl = (data && data.timeline) || {};
    eras = (tl.eras || []).map(function (e) {
      return { id: e.id, stage: e.stage, name: e.name, from: decimal(e.from) };
    }).filter(function (e) { return e.from != null && STAGES.indexOf(e.stage) > -1; })
      .sort(function (a, b) { return a.from - b.from; });

    var roles = work.map(function (w) {
      return { w: w, birth: decimal(w.start), death: w.end ? decimal(w.end, true) : null };
    }).filter(function (x) { return x.birth != null; })
      .sort(function (a, b) { return a.birth - b.birth; });

    var first = roles.length ? roles[0].birth : 2012;
    if (eras.length) first = Math.min(first, eras[0].from);
    T0 = first - 0.6;
    var spanAll = Math.max(1, NOW - first);

    orgs = [];
    var depths = [0.62, 0.86, 0.36, 0.74, 0.22, 0.94, 0.5, 0.3, 0.8, 0.44];
    roles.forEach(function (x, i) {
      /* an unscored role still gets a plant, at a middling height */
      var w = x.w, impact = Number.isFinite(w.impact) ? w.impact : 40;
      var rank = roles.length > 1 ? i / (roles.length - 1) : 0.5;
      var when = (x.birth - first) / spanAll;
      var d = depths[(hash(w.id) + i) % depths.length];
      if (impact >= 80) d = 0.5 + 0.2 * ((hash(w.id) % 100) / 100);
      orgs.push(organism(w.id, {
        label: w.org, planted: true, kind: w.kind, impact: impact,
        birth: x.birth, death: x.death, life: x.death == null ? null : Math.max(0.08, x.death - x.birth),
        hMax: 0.2 + 0.52 * impact / 100,
        uf: 0.8 * (0.45 * rank + 0.55 * when), d: d
      }));
    });

    /* keep neighbours from standing inside one another */
    var planted = orgs.slice().sort(function (a, b) { return a.uf - b.uf; });
    for (var pass = 0; pass < 5; pass++) {
      for (var i = 1; i < planted.length; i++) {
        var gap = planted[i].uf - planted[i - 1].uf, min = Math.abs(planted[i].d - planted[i - 1].d) < 0.2 ? 0.056 : 0.028;
        if (gap < min) { planted[i].uf += (min - gap) * 0.6; planted[i - 1].uf -= (min - gap) * 0.4; }
      }
    }
    planted.forEach(function (o) { o.uf = clamp(o.uf, 0.005, 0.8); });

    /* threads to the two nearest things that were already there */
    var byBirth = orgs.slice().sort(function (a, b) { return a.birth - b.birth; });
    byBirth.forEach(function (o, i) {
      var older = byBirth.slice(0, i).sort(function (a, b) {
        return (Math.abs(a.uf - o.uf) + Math.abs(a.d - o.d) * 0.12) - (Math.abs(b.uf - o.uf) + Math.abs(b.d - o.d) * 0.12);
      }).slice(0, 2);
      var r = rng(hash('link:' + o.id));
      older.forEach(function (n) {
        var pts = [], steps = 9, du = n.uf - o.uf, dd = n.d - o.d;
        for (var s = 0; s <= steps; s++) {
          var t = s / steps, wob = Math.sin(t * Math.PI);
          pts.push(du * t + (r() - 0.5) * 0.012 * wob, dd * t + (r() - 0.5) * 0.1 * wob);
        }
        o.links.push({ pts: pts, seed: r(), from: n.birth });
      });
    });

    /* awards and press belong to whatever was doing the most that year */
    function hostFor(year) {
      var best = null;
      orgs.forEach(function (o) {
        if (!o.planted || o.birth > year + 0.99) return;
        if (o.death != null && o.death < year) return;
        if (!best || o.impact > best.impact) best = o;
      });
      if (best) return best;
      orgs.forEach(function (o) {
        if (o.planted && (!best || Math.abs(o.birth - year) < Math.abs(best.birth - year))) best = o;
      });
      return best;
    }
    ((data && data.awards) || []).forEach(function (a) {
      if (!Number.isFinite(a.year)) return;
      var o = hostFor(a.year); if (!o) return;
      var h = hash('award:' + (a.id || a.title)), tips = [];
      o.strands.forEach(function (s, i) { if (s.tip === 'head' || s.parent < 0) tips.push(i); });
      var t = Math.max(o.birth + 0.1, a.year + 0.12 + 0.76 * ((h % 1000) / 1000));
      if (o.death != null) t = Math.min(t, Math.max(o.birth + 0.05, o.death - 0.02));
      o.blooms.push({
        t: t, strand: tips[(h >>> 10) % tips.length], s: 0.5 + 0.5 * (((h >>> 4) % 100) / 100), seed: (h % 997) / 997,
        du: ((((h >>> 6) % 200) / 100) - 1) * 0.026, dd: ((((h >>> 14) % 200) / 100) - 1) * 0.07, form: 0
      });
    });
    ((data && data.press) || []).forEach(function (p) {
      if (!Number.isFinite(p.year)) return;
      var o = hostFor(p.year); if (!o) return;
      var h = hash('press:' + (p.id || p.title));
      o.spores.push({ t: Math.max(o.birth + 0.05, p.year + 0.1 + 0.8 * ((h % 1000) / 1000)), seed: (h % 991) / 991, drift: ((h >>> 12) % 100) / 100 });
    });

    /* the tree line: every community that shares the medium. They seed in
       over the years once seeds can take, stay seedlings while the world is
       seedlings, and are only a tree line once there is a forest. */
    var forest = null;
    eras.forEach(function (e) { if (e.stage === 'seed') forest = e.from + 0.6; });
    if (forest == null) forest = Math.max(first, NOW - 6);
    var comm = (data && data.communities) || [];
    comm.forEach(function (c, i) {
      var name = c.name || ('community ' + i), r = rng(hash('tree:' + name));
      var near = r() < 0.22;
      orgs.push(organism('tree:' + name, {
        label: name, planted: false, impact: 30 + r() * 40, grow: r() < 0.4 ? growConifer : growBroadleaf,
        birth: lerp(forest, Math.max(forest + 0.1, NOW - 0.7), (i + r() * 0.8) / Math.max(1, comm.length)),
        death: null, life: null,
        hMax: near ? 0.22 + 0.2 * r() : 0.3 + 0.42 * r(),
        uf: 0.03 + 0.95 * Math.pow(r(), 0.75), d: near ? 0.55 + 0.42 * r() : 0.02 + 0.3 * r()
      }));
    });

    /* Seeds arrive before they sprout. Anything that will not begin until
       later lies on the ground from the seed era on, waiting for its year. */
    var seedFrom = null;
    eras.forEach(function (e) { if (e.stage === 'seed') seedFrom = e.from; });
    orgs.forEach(function (o) {
      o.seedAt = null;
      if (seedFrom == null || o.birth <= seedFrom + 0.4) return;
      var latest = Math.min(o.birth - 0.25, seedFrom + 3.6);
      o.seedAt = lerp(seedFrom + 0.25, Math.max(seedFrom + 0.3, latest), (hash('seed:' + o.id) % 1000) / 1000);
    });

    /* what form was the plant in when the award arrived? that fixes how the
       award looks: an amber cell, an amber cap, or a flower */
    orgs.forEach(function (o) {
      o.bornForm = complexity(o.birth);
      o.blooms.forEach(function (b) { b.form = formOf(o, b.t + 0.3); });
    });

    orgs.sort(function (a, b) { return a.d - b.d; });

    motes = []; flies = [];
    var mr = rng(hash('motes'));
    for (var m = 0; m < 70; m++) motes.push({ x: mr(), y: mr(), s: 0.5 + mr() * 1.1, ph: mr() * TAU, sp: 0.2 + mr() * 0.8 });
    for (var f = 0; f < 40; f++) flies.push({ x: mr(), y: mr(), ph: mr() * TAU, sp: 0.4 + mr(), d: mr() });

    ready = true;
  }

  /* How far along its own development a thing is. Things that were there
     from the start follow the world. Things that arrive later go through
     seed and seedling on their own clock — quickly, if they did not last. */
  function formOf(o, year) {
    var end = o.death == null ? year : Math.min(year, o.death);
    var lived = Math.max(0, end - o.birth);
    var world = complexity(o.death == null ? year : Math.min(year, o.death + 0.25));
    if (world < 4) world -= o.lag;
    if (o.bornForm == null || o.bornForm < 1.95) return Math.max(0, world);
    var pace = o.life == null ? 1.25 : Math.min(o.life, 1);
    return Math.max(0, Math.min(world, 2 + 2.6 * lived / pace));
  }

  /* ---------- geometry ---------- */

  function unit() { return (H / 900) * (W < 700 ? 0.8 : 1); }
  /* While the camera is still high over the floor it is also close to it:
     cells, threads and seeds are drawn larger until it drops to eye level. */
  var zoom = 1;
  function depthScale(d) { return (0.4 + 0.8 * d) * unit() * zoom; }
  function parallax(d) { return 0.35 + 0.65 * d; }
  function gX(uf, d) {
    var pf = parallax(d), lw = 1 + (WORLD - 1) * pf;
    return (0.26 + uf * (lw - 0.34) - cam * (WORLD - 1) * pf) * W + pointerX * pf * 14;
  }
  function gY(d) { return horizon + (H - horizon) * (0.05 + 0.97 * Math.pow(clamp(d, 0, 1.15), 1.55)); }
  function camT() {
    var year = shown.year, f = 0;
    for (var i = 0; i < orgs.length; i++) {
      var o = orgs[i];
      if (!o.planted || o.birth > year) continue;
      f = Math.max(f, o.uf * smooth(0, 1.2, year - o.birth));
    }
    return clamp(f + 0.2 * shown.drift, 0, 1);
  }

  var HEIGHT_AT = [[0, 0], [2.15, 0], [2.5, 0.07], [3, 0.24], [3.5, 0.5], [4, 0.78], [4.6, 1]];
  function heightAt(c) {
    for (var i = 1; i < HEIGHT_AT.length; i++) {
      if (c <= HEIGHT_AT[i][0]) {
        return lerp(HEIGHT_AT[i - 1][1], HEIGHT_AT[i][1], (c - HEIGHT_AT[i - 1][0]) / (HEIGHT_AT[i][0] - HEIGHT_AT[i - 1][0]));
      }
    }
    return 1;
  }

  /* per-frame state for one organism, shared by the ground pass and the body pass */
  function stateOf(o, year) {
    var age = year - o.birth;
    var waiting = age < 0 && o.seedAt != null && year >= o.seedAt - 0.16;
    if (age < -0.16 && !waiting) return null;
    var x = gX(o.uf, o.d);
    if (x < -0.45 * W || x > 1.45 * W) return null;
    var lived = Math.max(0, o.death == null ? age : Math.min(age, o.death - o.birth));
    var mature = o.life == null ? 3 : clamp(o.life, 0.25, 3);
    return {
      x: x, y: gY(o.d), sc: depthScale(o.d), age: age, lived: lived,
      fall: o.seedAt != null ? clamp(1 + (year - o.seedAt) / 0.16, 0, 1) : clamp(1 + age / 0.16, 0, 1),
      grow: easeOut(lived / mature),
      rest: o.death == null ? 0 : smooth(0, 1.1, year - o.death),
      form: age < 0 ? 0 : formOf(o, year),
      bin: pal.bin[Math.min(BINS - 1, (clamp(o.d, 0, 0.999) * BINS) | 0)]
    };
  }

  /* ---------- drawing: the ground layer ---------- */

  function drawThreads(o, st, year) {
    if (st.age < 0) return;
    var g = gctx, form = st.form;
    var reach = smooth(0.92, 1.95, form) * (0.25 + 0.75 * easeOut(st.lived / Math.min(o.life == null ? 1.5 : Math.max(0.3, o.life), 1.5)));
    if (reach <= 0.01) return;
    var bright = lerp(0.9, 0.42, smooth(2.1, 3.2, form)) * (1 - 0.45 * st.rest) * (o.planted ? 1 : 0.6);
    var segs = o.hyphae, lw = Math.max(0.9, 1.2 * st.sc);
    g.strokeStyle = st.rest > 0.5 ? st.bin.rest : st.bin.thread;
    g.lineCap = 'round';
    for (var pass = 0; pass < 2; pass++) {       /* trunks of the network, then the fine stuff */
      g.beginPath();
      for (var i = 0; i < segs.length; i += 6) {
        if ((segs[i + 5] === 0) !== (pass === 0)) continue;
        var b = segs[i + 4];
        if (b > reach) continue;
        var part = Math.min(1, (reach - b) * 16);
        var d0 = clamp(o.d + segs[i + 1], 0.01, 1.12), d1 = clamp(o.d + lerp(segs[i + 1], segs[i + 3], part), 0.01, 1.12);
        g.moveTo(gX(o.uf + segs[i], d0), gY(d0));
        g.lineTo(gX(o.uf + lerp(segs[i], segs[i + 2], part), d1), gY(d1));
      }
      g.globalAlpha = bright * (pass === 0 ? 1 : 0.7);
      g.lineWidth = pass === 0 ? lw * (1.5 + 1.3 * smooth(3, 4, form)) : lw;
      g.stroke();
    }
    /* runners to the neighbours, and — once there are roots — what moves along them */
    var join = smooth(1.25, 2, form), flow = smooth(2.9, 3.8, complexity(year));
    for (var li = 0; li < o.links.length && join > 0.01; li++) {
      var l = o.links[li], n = l.pts.length / 2, upto = join * (n - 1);
      g.beginPath();
      for (var k = 0; k <= Math.min(n - 1, Math.ceil(upto)); k++) {
        var t = Math.min(k, upto), k0 = Math.min(n - 2, t | 0), u = t - k0;
        var du = lerp(l.pts[k0 * 2], l.pts[k0 * 2 + 2], u), dd = clamp(o.d + lerp(l.pts[k0 * 2 + 1], l.pts[k0 * 2 + 3], u), 0.01, 1.12);
        if (k === 0) g.moveTo(gX(o.uf + du, dd), gY(dd)); else g.lineTo(gX(o.uf + du, dd), gY(dd));
      }
      g.globalAlpha = bright * 0.8; g.lineWidth = lw * 1.2; g.stroke();
      if (flow > 0.02 && join > 0.98 && !reduced) {
        /* old growth feeds new: the pulse runs from the neighbour to here */
        var ph = 1 - ((clock * 0.09 + l.seed) % 1), fp = ph * (n - 1), p0 = Math.min(n - 2, fp | 0), pu = fp - p0;
        var pdu = lerp(l.pts[p0 * 2], l.pts[p0 * 2 + 2], pu), pdd = clamp(o.d + lerp(l.pts[p0 * 2 + 1], l.pts[p0 * 2 + 3], pu), 0.01, 1.12);
        g.globalAlpha = flow * Math.sin(Math.PI * ph) * 0.95;
        g.fillStyle = css(pal.accent, 1);
        g.beginPath(); g.arc(gX(o.uf + pdu, pdd), gY(pdd), Math.max(1.4, 1.9 * st.sc), 0, TAU); g.fill();
      }
    }
    g.globalAlpha = 1;
  }

  function cap(x, y, size, sc, fill, alpha, grown) {
    var g = gctx, r = size * 5.2 * sc * grown, h = size * 7.5 * sc * grown;
    if (r < 0.6) return;
    g.globalAlpha = alpha * 0.9;
    g.strokeStyle = fill; g.lineWidth = Math.max(0.8, 1.3 * sc * size);
    g.beginPath(); g.moveTo(x, y); g.lineTo(x, y - h); g.stroke();
    g.fillStyle = fill;
    g.beginPath(); g.ellipse(x, y - h, r, r * 0.72, 0, Math.PI, TAU); g.closePath(); g.fill();
  }

  /* ---------- drawing: one organism ---------- */

  var scratch = new Float32Array(96);

  function drawOrganism(o, st, year) {
    var g = gctx, x = st.x, y = st.y, sc = st.sc, bin = st.bin, form = st.form, rest = st.rest;
    var still = reduced || calm;

    if (st.age < 0) {                     /* on its way down: a spore early on, a seed later */
      var fall = st.fall, fy = lerp(y - H * 0.6, y - 3 * sc, fall * fall), fx = x + (1 - fall) * 50 * sc;
      var late = (o.bornForm || 0) >= 1.95;
      g.fillStyle = late ? bin.mid : bin.hi; g.strokeStyle = bin.thread;
      if (late) {
        var tuft = 1 - smooth(0.9, 1, fall);              /* the tuft drops off once it has landed */
        g.globalAlpha = 0.9 * smooth(0, 0.2, fall);
        if (tuft > 0.02) {
          g.lineWidth = Math.max(0.6, 0.7 * sc);
          g.beginPath();
          for (var hI = -2; hI <= 2; hI++) { g.moveTo(fx, fy - 3 * sc); g.lineTo(fx + hI * 3.6 * sc, fy - 14 * sc + Math.abs(hI) * 1.5 * sc); }
          g.globalAlpha = 0.8 * tuft; g.stroke();
          g.globalAlpha = 0.9 * smooth(0, 0.2, fall);
        }
        g.lineWidth = Math.max(0.7, 0.8 * sc);
        g.beginPath(); g.ellipse(fx, fy, 3.2 * sc, 5.2 * sc, fall >= 1 ? 1.1 + o.seed : 0.2, 0, TAU); g.fill(); g.stroke();
      } else {
        g.globalAlpha = 0.9 * smooth(0, 0.25, fall);
        g.beginPath(); g.arc(fx, fy, 2.6 * sc, 0, TAU); g.fill();
      }
      g.globalAlpha = 1;
      return;
    }

    /* a clearing, so what stands here reads against the mat */
    if (o.planted) {
      var clr = (26 + 60 * o.impact / 100) * sc;
      g.fillStyle = css(pal.bg, 1);
      g.globalAlpha = 0.34; g.beginPath(); g.ellipse(x, y, clr, clr * 0.36, 0, 0, TAU); g.fill();
      g.globalAlpha = 0.3; g.beginPath(); g.ellipse(x, y, clr * 0.6, clr * 0.22, 0, 0, TAU); g.fill();
      g.globalAlpha = 1;
    }

    /* 0 — the founding cells. They stay where they landed, under everything. */
    var cellA = (1 - 0.74 * smooth(1.2, 2.4, form)) * (o.planted ? 1 : 0) * (1 - 0.3 * rest);
    if (cellA > 0.02) {
      var count = 1 + (o.cells - 1) * easeOut(st.lived / Math.min(o.life == null ? 1.4 : Math.max(0.3, o.life), 1.4));
      var rc = (4.6 + 2.4 * o.seed) * sc, whole = count | 0, frac = count - whole;
      g.lineWidth = Math.max(0.8, 1 * sc);
      g.strokeStyle = rest > 0.5 ? bin.rest : bin.mid;
      g.fillStyle = rest > 0.5 ? bin.rest : bin.hi;
      for (var k = 0; k < Math.ceil(count); k++) {
        var rr = rc * 1.8 * Math.sqrt(k), an = k * 2.39996 + o.ph;
        var cx = Math.cos(an) * rr, cy = Math.sin(an) * rr * 0.34, size = 1;
        if (k === whole && k > 0) {         /* mid-division: budding off its parent */
          var pr = rc * 1.8 * Math.sqrt(k >> 1), pa = (k >> 1) * 2.39996 + o.ph;
          cx = lerp(Math.cos(pa) * pr, cx, frac); cy = lerp(Math.sin(pa) * pr * 0.34, cy, frac); size = 0.45 + 0.55 * frac;
        }
        if (!still) { cx += Math.sin(clock * 1.3 + k * 1.7 + o.ph) * 0.7 * sc; cy += Math.cos(clock * 1.1 + k * 2.3) * 0.3 * sc; }
        g.globalAlpha = cellA * 0.22;
        g.beginPath(); g.ellipse(x + cx, y + cy, rc * size, rc * size * 0.82, 0, 0, TAU); g.fill();
        g.globalAlpha = cellA * 0.95; g.stroke();
        g.beginPath(); g.arc(x + cx + rc * 0.22, y + cy - rc * 0.14, rc * 0.27 * size, 0, TAU); g.fill();
      }
      g.globalAlpha = 1;
    }

    /* 1 — fruiting bodies on the mat */
    var capFill = rest > 0.5 ? bin.rest : bin.thread;
    for (var ci = 0; ci < o.caps.length; ci++) {
      var cp = o.caps[ci], up = smooth(cp.at, cp.at + 0.5, form);
      if (up <= 0.01) continue;
      var cd = clamp(o.d + cp.dd, 0.01, 1.1);
      cap(gX(o.uf + cp.du, cd), gY(cd), cp.size, depthScale(cd), capFill, 1 - 0.35 * smooth(2.6, 3.6, form), up);
    }
    g.globalAlpha = 1;

    /* 2 — the seed, and what comes out of it */
    var hpx = o.hMax * H * (sc / unit() / zoom) * (W < 700 ? 0.86 : 1) * heightAt(form) * (0.35 + 0.65 * st.grow);
    var seedA = smooth(1.82, 2.08, form) * (1 - smooth(2.7, 3.15, form));
    if (seedA > 0.02) {
      var split = smooth(2.2, 2.6, form), sr = (5 + 2.4 * o.seed) * sc;
      g.globalAlpha = seedA; g.fillStyle = rest > 0.5 ? bin.rest : bin.mid; g.strokeStyle = bin.thread; g.lineWidth = Math.max(0.7, 0.8 * sc);
      for (var half = -1; half <= 1; half += 2) {
        g.beginPath();
        g.ellipse(x + half * split * sr * 0.9, y - sr * 0.5 + split * sr * 0.3, sr * 0.62, sr * 1.15, half * (0.25 + split * 0.9), 0, TAU);
        g.fill(); g.stroke();
      }
      var root = smooth(2.12, 2.5, form);   /* the radicle goes down first */
      if (root > 0.02) {
        g.beginPath(); g.moveTo(x, y);
        g.quadraticCurveTo(x + 3 * sc * Math.sin(o.ph), y + 5 * sc * root, x + 5 * sc * Math.sin(o.ph), y + 9 * sc * root);
        g.stroke();
      }
      g.globalAlpha = 1;
    }

    var tipX = x, tipY = y - Math.max(hpx, 4 * sc);
    var shownFrac = [];

    if (hpx >= 1.5) {
      var revealMain = Math.pow(st.grow, 0.8);
      var hook = 2.5 * (1 - smooth(2.35, 2.95, form));
      var thick = (1.5 + 2.6 * smooth(2.8, 3.6, form) + 10 * smooth(3.7, 4.6, form) * (o.hMax / 0.72)) * sc;
      var leafA = smooth(3, 3.6, form), crownA = smooth(3.85, 4.45, form), headA = smooth(3.4, 3.9, form);

      for (var si = 0; si < o.strands.length; si++) {
        var s = o.strands[si], f;
        if (s.parent < 0) f = revealMain * (s.born <= 0 ? 1 : smooth(s.born, s.born + 0.6, form));
        else f = (shownFrac[s.parent] || 0) < s.at * 0.98 ? 0 : smooth(s.born, s.born + 0.6, form) * clamp((revealMain - s.at * 0.55) / 0.45, 0, 1);
        shownFrac[si] = f;
        if (f <= 0.01) continue;

        var m = Math.max(1, Math.ceil(f * (s.n - 1)));
        if (scratch.length < (m + 1) * 2) scratch = new Float32Array((m + 1) * 2 + 32);
        for (var j = 0; j <= m; j++) {
          var t = Math.min(j / (s.n - 1), f), fi = t * (s.n - 1), i0 = Math.min(s.n - 2, fi | 0), u = fi - i0;
          var ux = lerp(s.pts[i0 * 2], s.pts[i0 * 2 + 2], u), uy = lerp(s.pts[i0 * 2 + 1], s.pts[i0 * 2 + 3], u);
          if (!still) ux += 0.02 * Math.sin(clock * 0.9 + o.ph + uy * 2.4) * uy * uy;
          ux += rest * 0.04 * Math.sin(o.ph) * uy * uy;
          scratch[j * 2] = x + ux * hpx; scratch[j * 2 + 1] = y - uy * hpx;
        }
        if (si === 0 && hook > 0.03) {        /* the seedling comes up bent double */
          var pv = Math.max(1, (m * 0.55) | 0), ox = scratch[pv * 2], oy = scratch[pv * 2 + 1], qx = ox, qy = oy;
          for (var hj = pv + 1; hj <= m; hj++) {
            var vx = scratch[hj * 2] - ox, vy = scratch[hj * 2 + 1] - oy;
            ox = scratch[hj * 2]; oy = scratch[hj * 2 + 1];
            var th = hook * (hj - pv) / (m - pv) * (o.seed < 0.5 ? 1 : -1), co = Math.cos(th), sn = Math.sin(th);
            qx += vx * co - vy * sn; qy += vx * sn + vy * co;
            scratch[hj * 2] = qx; scratch[hj * 2 + 1] = qy;
          }
        }
        if (si === 0) { tipX = scratch[m * 2]; tipY = scratch[m * 2 + 1]; }

        /* stem: a dark body with a lit edge, tapering to the tip */
        var wpx = Math.max(0.9, s.w * thick), CUTS = 5;
        g.lineCap = 'round'; g.lineJoin = 'round';
        for (var q = 0; q < CUTS; q++) {
          var a0 = Math.round(m * q / CUTS), a1 = Math.round(m * (q + 1) / CUTS);
          if (a1 <= a0) continue;
          var taper = 1 - 0.78 * (q / (CUTS - 1));
          g.beginPath(); g.moveTo(scratch[a0 * 2], scratch[a0 * 2 + 1]);
          for (var jj = a0 + 1; jj <= a1; jj++) g.lineTo(scratch[jj * 2], scratch[jj * 2 + 1]);
          if (rest > 0.5) {
            g.globalAlpha = 0.85; g.strokeStyle = bin.rest; g.lineWidth = Math.max(0.8, wpx * taper); g.stroke();
          } else {
            g.globalAlpha = 0.96; g.strokeStyle = bin.wood; g.lineWidth = Math.max(1.2, wpx * taper * 1.25); g.stroke();
            g.strokeStyle = q >= CUTS - 2 ? bin.hi : bin.mid; g.lineWidth = Math.max(0.8, wpx * taper * 0.5); g.stroke();
          }
        }

        /* seed leaves, on the first shoot only */
        if (si === 0) {
          var cot = smooth(2.45, 2.95, form) * (1 - smooth(3.3, 3.9, form));
          if (cot > 0.03) {
            var cl = 7.5 * sc * cot, open = 0.25 + 1.05 * smooth(2.5, 3.1, form);
            g.fillStyle = rest > 0.5 ? bin.rest : bin.hi; g.globalAlpha = 0.85;
            for (var cs = -1; cs <= 1; cs += 2) {
              var ca = cs * open + (hook > 0.03 ? hook * (o.seed < 0.5 ? 1 : -1) : 0);
              g.beginPath();
              g.ellipse(tipX + Math.sin(ca) * cl * 0.9, tipY - Math.cos(ca) * cl * 0.9, cl * 0.42, cl, ca, 0, TAU);
              g.fill();
            }
          }
        }

        /* leaves */
        if (leafA > 0.02 && s.leaves.length) {
          g.fillStyle = rest > 0.5 ? bin.rest : bin.leaf;
          g.beginPath();
          for (var li = 0; li < s.leaves.length; li++) {
            var lf = s.leaves[li];
            if (f < lf.s) continue;
            var lg = leafA * clamp((f - lf.s) / 0.12, 0, 1);
            var fl = lf.s * (s.n - 1), il = Math.min(m - 1, fl | 0), ul = clamp(fl - il, 0, 1);
            var lx = lerp(scratch[il * 2], scratch[il * 2 + 2], ul), ly = lerp(scratch[il * 2 + 1], scratch[il * 2 + 3], ul);
            var ta = Math.atan2(scratch[il * 2 + 2] - scratch[il * 2], -(scratch[il * 2 + 3] - scratch[il * 2 + 1]));
            var la = ta + lf.side * lf.a + (still ? 0 : 0.09 * Math.sin(clock * 1.4 + li + o.ph));
            var L = lf.size * hpx * lg, dx = Math.sin(la), dy = -Math.cos(la);
            L = Math.max(L, 5 * sc * lg);
            var nx = -dy * L * 0.32, ny = dx * L * 0.32;
            g.moveTo(lx, ly);
            g.quadraticCurveTo(lx + dx * L * 0.5 + nx, ly + dy * L * 0.5 + ny, lx + dx * L, ly + dy * L);
            g.quadraticCurveTo(lx + dx * L * 0.5 - nx, ly + dy * L * 0.5 - ny, lx, ly);
          }
          g.globalAlpha = (rest > 0.5 ? 0.32 : 0.62) * leafA; g.fill();
        }

        if (f > 0.97) {
          var tx = scratch[m * 2], ty = scratch[m * 2 + 1];
          /* a canopy, once it is a tree; bare twigs if it is resting */
          if (s.crown && crownA > 0.02) {
            g.fillStyle = rest > 0.5 ? bin.rest : bin.leaf;
            g.beginPath();
            for (var pi2 = 0; pi2 < s.crown.length; pi2++) {
              var pf = s.crown[pi2], prr = pf.r * hpx * crownA;
              var px2 = tx + pf.x * hpx + (still ? 0 : Math.sin(clock * 0.8 + pi2 + o.ph) * 1.6 * sc), py2 = ty - pf.y * hpx;
              g.moveTo(px2 + prr, py2); g.arc(px2, py2, prr, 0, TAU);
            }
            g.globalAlpha = (rest > 0.5 ? 0.1 : 0.2) * crownA; g.fill();
            if (rest < 0.5) {               /* leaves catching what light there is */
              g.fillStyle = bin.hi; g.globalAlpha = 0.5 * crownA;
              g.beginPath();
              for (var pi3 = 0; pi3 < s.crown.length; pi3++) {
                var pg = s.crown[pi3];
                for (var dot = 0; dot < 4; dot++) {
                  var da = o.ph + pi3 * 1.9 + dot * 1.57, dr = pg.r * hpx * crownA * (0.35 + 0.45 * ((dot * 37 + pi3 * 11) % 10) / 10);
                  var ddx = tx + pg.x * hpx + Math.cos(da) * dr, ddy = ty - pg.y * hpx + Math.sin(da) * dr * 0.8;
                  g.moveTo(ddx + 1.2 * sc, ddy); g.arc(ddx, ddy, Math.max(0.8, 1.2 * sc), 0, TAU);
                }
              }
              g.fill();
            }
          } else if (s.tip === 'head' && headA > 0.02) {
            var hr = (1.8 + 1.5 * s.w) * sc * headA;
            g.globalAlpha = rest > 0.5 ? 0.55 : 0.95;
            g.strokeStyle = rest > 0.5 ? bin.rest : bin.hi; g.lineWidth = Math.max(0.7, 0.9 * sc);
            g.beginPath(); g.arc(tx, ty, hr, 0, TAU); g.stroke();
            if (rest < 0.5) { g.fillStyle = bin.hi; g.globalAlpha = 0.5; g.fill(); }
          }
        }
      }
      g.globalAlpha = 1;
    }

    /* amber: awards. What they are depends on what the plant was. */
    for (var bi = 0; bi < o.blooms.length; bi++) {
      var bl = o.blooms[bi], opened = smooth(0, 0.3, year - bl.t);
      if (opened <= 0) continue;
      g.fillStyle = bin.bloom; g.strokeStyle = bin.bloom;
      if (bl.form < 1.25) {                 /* a bright cell among the others */
        var ba = bi * 2.39996 + o.ph + 1, brr = (4.6 + 2.4 * o.seed) * sc * 1.8 * Math.sqrt(bi + 1.5);
        var bx = x + Math.cos(ba) * brr, by = y + Math.sin(ba) * brr * 0.34, br0 = 4.8 * sc * opened;
        g.globalAlpha = 0.9 - 0.3 * rest; g.beginPath(); g.arc(bx, by, br0, 0, TAU); g.fill();
        g.globalAlpha = 0.2; g.beginPath(); g.arc(bx, by, br0 * 2.3, 0, TAU); g.fill();
      } else if (bl.form < 2.95 || hpx < 26) {   /* an amber cap on the forest floor */
        var bd = clamp(o.d + bl.dd, 0.01, 1.1);
        cap(gX(o.uf + bl.du, bd), gY(bd), 0.75 + 0.6 * bl.seed, depthScale(bd), bin.bloom, 1 - 0.3 * rest, opened);
      } else {                              /* a flower on the branch — or a seed head, later */
        var bs = o.strands[bl.strand] || o.strands[0], bf = shownFrac[bl.strand] || 0;
        if (bf <= 0.05) { bs = o.strands[0]; bf = shownFrac[0] || 0; }
        var bp = pointOn(bs, Math.min(bl.s, bf));
        var bux = bp[0] + (still ? 0 : 0.02 * Math.sin(clock * 0.9 + o.ph + bp[1] * 2.4) * bp[1] * bp[1]) + rest * 0.04 * Math.sin(o.ph) * bp[1] * bp[1];
        var fx2 = x + bux * hpx, fy2 = y - bp[1] * hpx, fr = (2.6 + 1.4 * bl.seed) * sc * opened * 1.7, petals = 6;
        if (rest > 0.5) {
          g.globalAlpha = 0.6; g.lineWidth = Math.max(0.8, 0.9 * sc);
          g.beginPath();
          for (var pe = 0; pe < petals; pe++) {
            var pa2 = bl.seed * TAU + pe * TAU / petals;
            g.moveTo(fx2, fy2); g.lineTo(fx2 + Math.cos(pa2) * fr * 1.5, fy2 + Math.sin(pa2) * fr * 1.5);
          }
          g.stroke();
          g.beginPath(); g.arc(fx2, fy2, fr * 0.4, 0, TAU); g.fill();
        } else {
          g.globalAlpha = 0.92;
          g.beginPath();
          for (var pe2 = 0; pe2 < petals; pe2++) {
            var pa3 = bl.seed * TAU + pe2 * TAU / petals + (still ? 0 : 0.05 * Math.sin(clock + bi));
            g.moveTo(fx2 + Math.cos(pa3) * fr + fr * 0.55, fy2 + Math.sin(pa3) * fr);
            g.arc(fx2 + Math.cos(pa3) * fr, fy2 + Math.sin(pa3) * fr, fr * 0.55, 0, TAU);
          }
          g.fill();
          g.globalAlpha = 0.18; g.beginPath(); g.arc(fx2, fy2, fr * 2.7, 0, TAU); g.fill();
        }
      }
    }
    g.globalAlpha = 1;

    /* spores: press leaving the plant */
    for (var pi = 0; pi < o.spores.length; pi++) {
      var sp = o.spores[pi], since = year - sp.t;
      if (since < 0 || since > 3) continue;
      var env = smooth(0, 0.25, since) * (1 - smooth(1.6, 3, since));
      var ph = reduced ? sp.seed : (clock * (0.03 + 0.03 * sp.drift) + sp.seed) % 1;
      var sx2 = tipX + (ph * 200 * (0.4 + sp.drift) + Math.sin(ph * 9 + sp.seed * TAU) * 16) * sc;
      var sy2 = tipY - ph * H * 0.44 * (0.6 + 0.6 * sp.drift);
      g.globalAlpha = env * Math.pow(Math.sin(Math.PI * ph), 0.6) * 0.92;
      g.fillStyle = bin.spore;
      g.beginPath(); g.arc(sx2, sy2, Math.max(1.1, 1.7 * sc), 0, TAU); g.fill();
    }
    g.globalAlpha = 1;

    /* name the thing that has just been planted */
    if (o.planted && o.label) {
      var named = 0;
      if (st.age < 1) named = smooth(0, 0.12, st.age) * (1 - smooth(0.55, 1, st.age));
      if (named > 0.03) {
        var fs = Math.round(clamp(12 * (H / 900), 12, 13));
        g.font = '500 ' + fs + 'px "JetBrains Mono", ui-monospace, monospace';
        g.textBaseline = 'middle';
        var tw = g.measureText(o.label).width, lx2 = clamp(x + 12, 8, W - tw - 14), ly2 = clamp(y - 22 * sc - 10, 20, H - 14);
        g.globalAlpha = named * 0.9;
        g.fillStyle = css(pal.bg, 0.86);
        g.fillRect(lx2 - 6, ly2 - fs * 0.85, tw + 12, fs * 1.7);
        g.strokeStyle = css(pal.accent, 0.9); g.lineWidth = 1;
        g.beginPath(); g.moveTo(x, y - 2); g.lineTo(x, ly2); g.lineTo(lx2 - 6, ly2); g.stroke();
        g.fillStyle = css(pal.ink, 1);
        g.fillText(o.label, lx2, ly2 + 0.5);
        g.globalAlpha = 1;
      }
    }
  }

  function drawSky(tilt) {
    var g = gctx, i;
    g.fillStyle = css(pal.ink2, 1);         /* dust in the air, slower than everything else */
    for (i = 0; i < motes.length; i++) {
      var m = motes[i];
      var mx = ((m.x - cam * 0.12 + 4) % 1) * W, my = m.y * horizon * 0.96;
      var tw = reduced || calm ? 0.6 : 0.45 + 0.4 * Math.sin(clock * m.sp + m.ph);
      g.globalAlpha = tilt * tw * 0.5;
      g.beginPath(); g.arc(mx, my, m.s, 0, TAU); g.fill();
    }
    if (pal.moon) {                         /* earthrise, for the lunar palette */
      var ex = W * 0.8 - cam * W * 0.05, ey = horizon * 0.34, er = Math.max(18, H * 0.05);
      g.globalAlpha = tilt * 0.9;
      g.fillStyle = css(pal.algae, 1);
      g.beginPath(); g.arc(ex, ey, er, 0, TAU); g.fill();
      g.fillStyle = css(pal.bg, 0.94);
      g.beginPath(); g.arc(ex + er * 0.42, ey - er * 0.1, er * 1.02, 0, TAU); g.fill();
    }
    /* haze where the ground runs out */
    var hz = g.createLinearGradient(0, horizon - H * 0.07, 0, horizon + H * 0.1);
    hz.addColorStop(0, css(pal.bg, 0));
    hz.addColorStop(0.42, css(mix(pal.bg, pal.dim, 0.15), 0.94));
    hz.addColorStop(1, css(pal.bg, 0));
    g.globalAlpha = tilt;
    g.fillStyle = hz;
    g.fillRect(0, horizon - H * 0.07, W, H * 0.17);
    g.globalAlpha = 1;
  }

  function drawFlies(c) {
    var a = smooth(3.5, 4.2, c);
    if (a <= 0.01) return;
    var od = global.Culture ? global.Culture.od() : 0.02;
    var n = Math.min(flies.length, Math.round(5 + od * 20));   /* a fed culture keeps more of them */
    var g = gctx;
    g.fillStyle = css(pal.ink, 1);
    for (var i = 0; i < n; i++) {
      var f = flies[i];
      var t = reduced || calm ? f.ph : clock * 0.07 * f.sp + f.ph;
      var x = ((f.x + 0.07 * Math.sin(t * 1.3) - cam * 0.5 * (0.4 + f.d) + 4) % 1) * W;
      var y = lerp(horizon - H * 0.34, H * 0.96, f.y) + Math.sin(t * 2.1) * 18;
      var blink = reduced || calm ? 0.7 : Math.pow(0.5 + 0.5 * Math.sin(t * 6 + f.ph * 3), 3);
      g.globalAlpha = a * blink * 0.85;
      g.beginPath(); g.arc(x, y, 1.2 + f.d, 0, TAU); g.fill();
      g.globalAlpha = a * blink * 0.14;
      g.beginPath(); g.arc(x, y, 5 + 4 * f.d, 0, TAU); g.fill();
    }
    g.globalAlpha = 1;
  }

  /* The dish is toroidal, so it tiles without a seam. Top-down, one tile
     fills the plane. Tilted, the plane pulls back and the same culture
     repeats out to the horizon. */
  function drawPlane(tilt) {
    var src = global.Petri && global.Petri.canvas ? global.Petri.canvas() : null;
    if (!pctx || !src || !src.width) return;
    var e = smooth(0, 1, tilt);
    var tw = lerp(PW, PW / TILES, e);
    var th = lerp(PH, (PW / TILES) * (src.height / src.width) * 1.9, e);
    var cols = Math.ceil(PW / tw / 2) + 1, rows = Math.ceil(PH / th) + 1;
    pctx.imageSmoothingEnabled = true;
    /* One tile is centred on the plane, so that top-down it sits exactly over
       the viewport: a drag at a point on screen has to inoculate that point. */
    for (var r = 0; r < rows; r++) {
      for (var cI = -cols; cI <= cols; cI++) {
        pctx.drawImage(src, (PW - tw) / 2 + cI * tw, PH - (r + 1) * th, tw + 0.6, th + 0.6);
      }
    }
  }

  function placePlane(tilt, c) {
    var th = tilt * TILT_MAX;
    var hl = H * PLANE_H;
    var sx = lerp(1 / PLANE_W, 1, tilt), sy = lerp(1 / PLANE_H, 1, tilt);
    var P = H, yo = H * (0.5 + 0.44 * tilt);
    els.plane.style.perspective = P + 'px';
    els.plane.style.perspectiveOrigin = '50% ' + yo.toFixed(1) + 'px';
    els.ground.style.transform = 'rotateX(' + th.toFixed(4) + 'rad) scale(' + sx.toFixed(4) + ',' + sy.toFixed(4) + ')';
    var h = hl * sy;
    horizon = yo + (H - h * Math.cos(th) - yo) * P / (P + h * Math.sin(th));
    if (els.sky) {
      els.sky.style.opacity = smooth(0.05, 0.9, tilt).toFixed(3);
      els.sky.style.height = Math.max(0, horizon + 2).toFixed(1) + 'px';
    }
    /* Under the lens the culture is the subject. As ground it is a floor:
       it dims as things grow on it, so they read against it. */
    els.ground.style.opacity = (lerp(0.72, 0.42, smooth(0, 0.5, tilt)) - 0.14 * smooth(0.5, 2, c)).toFixed(3);
  }

  function draw() {
    var tilt = shown.tilt, year = shown.year, c = complexity(year);
    placePlane(tilt, c);
    drawPlane(tilt);
    gctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    gctx.clearRect(0, 0, W, H);
    if (tilt < 0.03 || !ready) return;
    cam = camT();
    zoom = lerp(2.1, 1, smooth(0.5, 0.92, tilt));
    drawSky(tilt);
    if (tilt < 0.3) return;                 /* nothing lands until there is ground */
    var fade = smooth(0.3, 0.48, tilt), i, states = [];
    if (fade < 1) { gctx.save(); gctx.globalAlpha = fade; }
    for (i = 0; i < orgs.length; i++) states[i] = stateOf(orgs[i], year);
    for (i = 0; i < orgs.length; i++) if (states[i]) drawThreads(orgs[i], states[i], year);
    for (i = 0; i < orgs.length; i++) if (states[i]) drawOrganism(orgs[i], states[i], year);
    drawFlies(c);
    if (fade < 1) gctx.restore();
  }

  /* ---------- scroll → time ---------- */

  function measure() {
    var sy = window.pageYOffset || 0, vh = window.innerHeight || H;
    var hero = document.querySelector('.hero');
    var secs = document.querySelectorAll('main .sec');
    var heroEnd = hero ? hero.getBoundingClientRect().bottom + sy : vh;
    var doc = document.documentElement.scrollHeight;
    var lastTop = doc - vh;
    if (secs.length) {
      var r = secs[secs.length - 1].getBoundingClientRect();
      lastTop = r.top + sy + Math.min(r.height * 0.5, vh * 0.5);
    }
    runFrom = heroEnd;
    runTo = Math.max(runFrom + vh, lastTop);
    tiltEnd = Math.max(vh * 0.5, heroEnd - vh * 0.3);
    driftFrom = runTo - vh * 0.5;
    driftTo = Math.max(driftFrom + 1, doc - vh);
  }

  function progress(line) { return clamp((line - runFrom) / (runTo - runFrom), 0, 1); }
  function yearFor(p) {
    var first = eras.length ? eras[0].from : 2012;
    if (p < LEAD) return lerp(T0, first, smooth(0, LEAD, p));
    return Math.min(NOW, yearAt(STAGES.indexOf(eras.length ? eras[0].stage : 'microbe') + (p - LEAD) / (1 - LEAD) * (complexity(NOW) - STAGES.indexOf(eras.length ? eras[0].stage : 'microbe'))));
  }

  /* Scroll is only ever read here, once per frame, never in a scroll handler. */
  function read() {
    var sy = window.pageYOffset || 0, vh = window.innerHeight || H;
    target.drift = clamp((sy - driftFrom) / (driftTo - driftFrom), 0, 1);
    target.year = override != null ? override : yearFor(progress(sy + vh * 0.5));
    /* The camera comes down in two moves. Scrolling off the hero tips it to
       a slant, so the first cells and the mycelium have a whole floor to
       spread over. It only drops to eye level once things start to stand up. */
    target.tilt = TILT_FLOOR * smooth(vh * 0.12, tiltEnd, sy)
      + (1 - TILT_FLOOR) * smooth(0.7, 2.7, complexity(target.year));
  }

  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function tell() {
    var year = shown.year, era = eraAt(year), down = shown.tilt < 0.25;
    var stage = down ? 'top-down' : era ? era.stage : 'bare';
    var whole = Math.floor(year + 1e-6), mo = Math.min(11, Math.floor((year - whole) * 12 + 1e-6));
    var before = year < (eras.length ? eras[0].from : 2012);
    var tick = (before ? 'before' : MONTHS[mo] + ' ' + whole) + '|' + stage;
    if (tick !== lastTick) {
      lastTick = tick;
      if (global.Culture && global.Culture.setEpoch) {
        global.Culture.setEpoch({
          year: year, text: before ? 'before' : MONTHS[mo] + ' ' + whole, stage: stage,
          name: down ? 'under the lens' : era ? era.name : 'bare ground',
          complexity: complexity(year)
        });
      }
    }
    if (stage !== lastStage) {
      lastStage = stage;
      document.documentElement.dataset.stage = stage;
      if (global.Petri && global.Petri.setSteps) global.Petri.setSteps(down ? (quality > 1 ? 3 : 6) : 2);
    }
    if (global.Petri && global.Petri.setStage) global.Petri.setStage(clamp(complexity(year) / 4, 0, 1) * shown.tilt);
  }

  function settle(dt) {
    var k = 1 - Math.pow(0.0012, dt);       /* frame-rate independent ease */
    ['year', 'tilt', 'drift'].forEach(function (key) {
      var d = target[key] - shown[key];
      if (Math.abs(d) > (key === 'year' ? 0.002 : 0.0005)) shown[key] += d * k;
      else shown[key] = target[key];
    });
  }

  function frame(t) {
    if (!running) return;
    var dt = Math.min(0.05, (t - lastT) / 1000 || 0.016), raw = t - lastT;
    lastT = t; clock += dt;
    raf = requestAnimationFrame(frame);

    /* Watch the frame time and step down if the device is not keeping up.
       Gaps over a quarter-second are a tab switch, not a slow frame. */
    if (raw > 0 && raw < 250) {
      frames++;
      if (raw > 24) slow++;
      if (frames >= 90) {
        if (slow > 40 && quality < 2) { quality++; sizeCanvases(); if (global.Petri && global.Petri.setSteps) global.Petri.setSteps(shown.tilt < 0.25 ? (quality > 1 ? 3 : 6) : 2); }
        frames = 0; slow = 0;
      }
    }
    read(); settle(dt); tell();
    odd = !odd;
    if (quality > 1 && odd) return;         /* half rate: time still advances, the picture waits a frame */
    draw();
  }

  /* One frame, no easing. With `cuts` (reduced motion) the world does not
     glide between states at all: it holds one still per stage and swaps. */
  function still(cuts) {
    read();
    if (cuts) {
      target.tilt = target.tilt < 0.25 ? 0 : target.tilt;
      target.drift = 0;
      if (override == null) {
        var era = eraAt(target.year), i = eras.indexOf(era);
        var next = i > -1 && i + 1 < eras.length ? eras[i + 1].from : NOW;
        target.year = !era ? T0 : target.year >= NOW - 0.05 || i === eras.length - 1 ? NOW : next - 0.02;
        if (target.tilt > 0) target.tilt = TILT_FLOOR + (1 - TILT_FLOOR) * smooth(0.7, 2.7, complexity(target.year));
      }
    }
    shown.year = target.year; shown.tilt = target.tilt; shown.drift = target.drift;
    tell(); draw();
  }
  function quiet() { if (reduced) still(true); else if (calm && !running) still(false); }

  /* Canvas sizes for the current quality. The ground is a soft texture, so
     it is given a pixel budget rather than the screen's resolution — on a
     phone the plane is taller than it is wide and would otherwise cost more
     than it does on a desktop. */
  function sizeCanvases() {
    var cap = quality > 0 ? 1 : (W < 700 ? 1.5 : 2);
    DPR = Math.min(window.devicePixelRatio || 1, cap);
    els.garden.width = Math.round(W * DPR); els.garden.height = Math.round(H * DPR);
    var wl = W * PLANE_W, hl = H * PLANE_H;
    var budget = (W < 700 ? 600000 : 1300000) * (quality > 0 ? 0.5 : 1);
    var q = Math.min(1, Math.sqrt(budget / (wl * hl)));
    PW = Math.max(64, Math.round(wl * q)); PH = Math.max(64, Math.round(hl * q));
    els.ground.width = PW; els.ground.height = PH;
    els.ground.style.width = wl + 'px'; els.ground.style.height = hl + 'px';
    els.ground.style.left = ((W - wl) / 2) + 'px'; els.ground.style.top = (H - hl) + 'px';
  }

  function resize() {
    /* The world is sized in lvh, so the phone's URL bar sliding away does
       not resize it mid-scroll and make the clock jump. */
    var w = window.innerWidth, h = els.world.clientHeight || window.innerHeight;
    if (w === W && Math.abs(h - H) < 2) { measure(); quiet(); return; }
    W = w; H = h;
    sizeCanvases();
    measure();
    quiet();
  }

  var api = {
    init: function () {
      els.world = document.getElementById('world');
      els.sky = document.getElementById('sky');
      els.plane = document.getElementById('plane');
      els.ground = document.getElementById('ground');
      els.garden = document.getElementById('garden');
      if (!els.world || !els.plane || !els.ground || !els.garden || !els.garden.getContext) return false;
      gctx = els.garden.getContext('2d');
      pctx = els.ground.getContext('2d', { alpha: false });
      if (!gctx || !pctx) return false;
      reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      buildPalette();
      resize();

      var pending = null;
      function remeasure() {
        if (pending) return;
        pending = setTimeout(function () { pending = null; measure(); quiet(); }, 120);
      }
      window.addEventListener('resize', resize);
      if ('ResizeObserver' in window) new ResizeObserver(remeasure).observe(document.body);
      window.addEventListener('load', remeasure);
      window.addEventListener('scroll', quiet, { passive: true });
      if (reduced) {
        still(true);
      } else {
        window.addEventListener('pointermove', function (e) {
          if (e.pointerType === 'touch') return;
          pointerX = (e.clientX / Math.max(1, W)) * 2 - 1;
        }, { passive: true });
        running = true;
        raf = requestAnimationFrame(frame);
      }
      return true;
    },
    setData: function (data) { build(data); measure(); quiet(); },
    measure: function () { measure(); quiet(); },
    repalette: function () { buildPalette(); if (!running && gctx) draw(); },
    /* `hard` is the tab going away: stop outright. Otherwise the reader has
       paused the culture: stop swaying, but still follow the scroll. */
    pause: function (hard) { running = false; calm = !hard; if (raf) cancelAnimationFrame(raf); raf = null; },
    resume: function () {
      if (running || reduced || !gctx) return;
      calm = false; running = true; lastT = 0; raf = requestAnimationFrame(frame);
    },
    /* The impact scrubber can take the clock for as long as it is in use. */
    hold: function (year) { override = year == null ? null : clamp(year, T0, NOW); quiet(); },
    year: function () { return shown.year; },
    now: function () { return NOW; },
    stage: function () { return lastStage; },
    eras: function () { return eras.slice(); },
    /* Where on the page a given year is — for the terminal's `year`. */
    whereIs: function (year) {
      var first = eras.length ? eras[0].from : 2012, base = STAGES.indexOf(eras.length ? eras[0].stage : 'microbe');
      var y = clamp(year, first, NOW);
      var p = LEAD + (1 - LEAD) * (complexity(y) - base) / Math.max(0.01, complexity(NOW) - base);
      return runFrom + p * (runTo - runFrom) - (window.innerHeight || H) * 0.5;
    },
    quality: function () { return quality; },
    census: function () {
      var year = shown.year, out = { plants: 0, dormant: 0, blooms: 0, spores: 0, wild: 0 };
      orgs.forEach(function (o) {
        if (o.birth > year) return;
        if (!o.planted) { out.wild++; return; }
        out.plants++;
        if (o.death != null && o.death <= year) out.dormant++;
        o.blooms.forEach(function (b) { if (b.t <= year) out.blooms++; });
        o.spores.forEach(function (s) { if (s.t <= year) out.spores++; });
      });
      return out;
    }
  };

  global.Succession = api;
})(window);
