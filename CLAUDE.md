# elliotroth.me

A static portfolio site for Elliot Roth that presents itself as a live algae
culture. No build step, no framework, no dependencies. Open `index.html`
through a local HTTP server and it runs. Deployed by Netlify from the
repository root — no build command, so a merge to `main` publishes as-is.

```
python3 -m http.server 8000     # then open http://localhost:8000
node scripts/validate.mjs       # gate on /data — must pass before merge
node scripts/check-links.mjs    # networked, advisory, never fails a build
```

## Shape of the repo

```
index.html              semantic shell; every list is empty until JS fills it
assets/css/main.css     all styling; design tokens live on :root
assets/js/petri.js      Gray-Scott reaction-diffusion: the culture, and the ground
assets/js/culture.js    the OD600 state machine + localStorage persistence
assets/js/succession.js the world behind the page: scroll is time, dish to forest
assets/js/render.js     fetches data/*.json and builds every section
assets/js/terminal.js   the bench terminal (grep really does search the data)
assets/js/main.js       wiring: rail nav, reveals, HUD, konami, visibility
data/*.json             the entire corpus — the only thing the agent may edit
scripts/validate.mjs    schema gate
netlify.toml            publish root, cache headers, content security policy
assets/og.png           the link-preview card — a real frame of the simulation
scripts/og/             regenerates that card (template + Playwright runner)
.github/agent/CURATOR.md  the curator agent's brief
.github/workflows/       curator (scheduled) + validate (CI)
```

## The rule that matters

**One deliberate exception to the rule below:** the JSON-LD `Person` block in
`index.html` is static. Crawlers do not execute JavaScript, so it cannot be
rendered from `profile.json` at runtime. `scripts/validate.mjs` compares the two
and fails the build if they drift.

**Content lives in `data/`. Presentation lives everywhere else.** Adding a press
item, a role or an award means editing JSON, never HTML. If you find yourself
hardcoding a fact into `index.html` or a `.js` file, it belongs in `data/`
instead.

`scripts/validate.mjs` is the contract between the two. Change a data shape and
you change the validator in the same commit.

## Conventions

- Vanilla ES5-flavoured JS in IIFEs attached to `window` — deliberately no
  modules, no bundler, no `type="module"`, so the site works from any static
  host and from `file://`-adjacent setups without tooling.
- Everything user-visible passes through `esc()` in `render.js`. Every URL
  passes through `safeUrl()`, which only lets `http(s)` through. Data is
  written by an agent that reads the open internet; treat it as untrusted.
- The culture meter (`Culture.od()`) may gate **toys** — palettes, easter eggs,
  the terminal's flashier commands. It must never gate **content**. Anyone who
  lands on this page can read every word of it without interacting at all.
- Respect `prefers-reduced-motion`: the simulation renders a static frame and
  stops, and reveal animations are disabled.
- `netlify.toml` ships a CSP with `script-src 'self'` and no `'unsafe-inline'`
for scripts. The one outside host it names is Cloudflare's Web Analytics
beacon, which Cloudflare injects at the edge (it is not in this repo). `style-src` allows `'unsafe-inline'` because org marks set a CSS
variable through a style attribute. Fonts are self-hosted. Adding an inline
`<script>`, a CDN dependency or an external beacon means updating that policy
in the same commit, or the browser will refuse the resource in production
while everything still works locally.

## The world behind the page

`succession.js` draws a fixed backdrop that scrolling moves through time. The
camera starts top-down over the dish, tilts until the agar is ground, and by
the foot of the page five stages have played out on it: microbe, mycelium,
seed, plant, forest. It is a backdrop and only a backdrop — **the page's
headings do not name the stages**, and no section exists to explain them. The
only places the metaphor is put into words are the meter (`Mar 2016 · Seeds`),
the terminal's `succession` command and four lines of key in the footer.

What it draws is the corpus, so adding data changes the picture:

- a plant is a role in `work.json` — planted at `start`, height from `impact`,
  dormant after `end`. `impact` is optional: a role without one is listed but
  left off the chart, and its plant gets a middling height
- anything amber is an award in `awards.json`
- a drifting spore is a press item in `press.json`
- the tree line is `communities.json`

`data/timeline.json` has two arrays. `events` is content: the dated chronology
rendered under "impact". `eras` is staging: the year each stage begins. Change
an era's `from` and the forest arrives earlier or later; nothing on the page
reads differently.

Three rules when touching it:

- Everything is generated once from a PRNG seeded by record id, then *revealed*
  by the clock. Never call `Math.random()` at draw time and never simulate
  forward, or scrolling back up will not un-grow it.
- Scroll is read once per frame inside the animation loop, not in a scroll
  handler. Under `prefers-reduced-motion` there is no loop: the world holds one
  still per stage and swaps between them.
- Sections are read through plates over the canvas. `--plate-alpha` is the
  number that keeps muted text at 4.5:1 with the brightest thing the garden
  draws behind it; `scripts/contrast.mjs` fails if it drops too far.

## The link preview

`assets/og.png` is not a mockup of the site — it is a screenshot of the site's
own `petri.js` simulation, run to a dense frame and captured at 1200x630. To
regenerate it (after a palette change, a new strapline, a different seed):

```
python3 -m http.server 8777 &
node scripts/og/make-og.mjs
```

It needs Playwright available. `index.html` points `og:image` and
`twitter:image` at the absolute URL, which is what crawlers require — a relative
path silently yields no preview.

`node scripts/og/audit.mjs` checks the page against what LinkedIn, X and Slack
actually require: absolute image URL, >= 1200x627, under 5 MB, no duplicate og
tags, a static title, and a JSON-LD `Person` whose `sameAs` ties the site to the
social profiles. It catches every fault LinkedIn's Post Inspector reports, but
it cannot flush LinkedIn's cache — only the Inspector itself can do that.

## The agent

`.github/workflows/curator.yml` runs Claude Code twice a week, following
`.github/agent/CURATOR.md`. It may only touch `data/`; the workflow fails the
run if anything else moved. It opens a draft PR — nothing auto-merges.

It needs one repository secret: `ANTHROPIC_API_KEY`. Without it the workflow
logs a notice and exits cleanly rather than failing every schedule.
