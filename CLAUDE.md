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
assets/js/petri.js      Gray-Scott reaction-diffusion running the hero canvas
assets/js/culture.js    the OD600 state machine + localStorage persistence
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
for scripts. `style-src` allows `'unsafe-inline'` because org marks set a CSS
variable through a style attribute. Fonts are self-hosted. Adding an inline
`<script>`, a CDN dependency or an external beacon means updating that policy
in the same commit, or the browser will refuse the resource in production
while everything still works locally.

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
