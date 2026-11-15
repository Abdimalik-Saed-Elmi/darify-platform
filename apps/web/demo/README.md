# demo:click

Drives a running demo in a real browser and saves screenshots. New files only; the one existing file touched is the `demo:click` line in `package.json`.

    npm run demo:click -- --manifest demo/manifest-guide.json     (the Features Guide shots)
    npm run demo:click -- --manifest demo/manifest-walk.json      (the money-flow walk, docs/demo/screens)
    npm run demo:click -- --manifest demo/manifest-guide.json --only dashboard,buildings
    npm run demo:click -- --manifest demo/manifest-guide.json --list

Environment: `DEMO_WEB_URL` (default http://localhost:3000), `DEMO_REFS` (the demo's `.demo/refs.json`, needed for `{refs.association.id}`),
`DEMO_SHOTS_DIR` (overrides the manifest's `out`), `DEMO_PASSWORD`, `DEMO_SESSIONS_DIR`.

A manifest has `logins` (a name to an email), `shots` (one page each: `name`, `login`, `route`, optional `waitText` and `setup` steps) and `scenes`
(`name`, `login`, `steps`). Steps: `goto`, `waitText`, `waitGone`, `click` ("text" or `{row: "text in a table row", nth}` (the nth button or link of that row) or `{text, nth, exact, within}` or `{css}`), `type`
(`{nearLabel|placeholder|label|css, text}`), `press`, `sleep`, `scrollTo`, `scrollTop`, `hide` (css), `login` (switch user), `shot` (file name, optional `fullPage`, or `dialog: true` for the dialog over the dimmed page and `dialog: "only"` for the dialog box alone),
`waitDialog` (true, or the text one of the open dialogs must contain).
Anything in a string like `{refs.association.id}` is read from `DEMO_REFS`.

A scene that fails keeps a picture of where it stopped in `<out>/_failed/` and the run exits 1.

The shot names in `manifest-guide.json` are the names `docs/spec/features-guide/content.md` asks for. The guide builds only when every one exists.
