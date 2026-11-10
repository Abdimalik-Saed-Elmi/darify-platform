# The Features Guide, version 4

Regenerate the PDF (the demo screens must have been captured into `shots/` first):

    node docs/spec/features-guide/build.mjs

That reads `content.md` (the words; a non-engineer can edit it) and `shots/` (real screenshots from the demo),
and writes `docs/spec/Sukaan-Features-Guide-v4.pdf`. A feature with no screenshot fails the build and is listed.

Capture the screenshots first, from the sukaan-web project (branch `spike/b13-demo-click`), against a running demo:

    npm run demo:click -- --manifest demo/manifest-guide.json

Files here: `ANATOMY.md` (what v3 looks like, measured), `FEATURE-MAP.md` (the screen behind each page),
`template.html` (the look), `build.mjs`, `assets/` (the logo), `shots/` (not committed), `content.md`.

Options: `--check` (validate without printing), `--content`, `--shots`, `--out`. Puppeteer is taken from the web
project's `node_modules`; set `SUKAAN_PUPPETEER_FROM` to its `package.json` if it is not at `C:\dev\sukaan-wt\b12-web`.
