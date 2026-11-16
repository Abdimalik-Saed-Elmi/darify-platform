# Track 4: the sign-in page on the design tokens

16 November 2026. The owner's note of 17:50, track 4 of eight: "put the sign-in page onto the design tokens."

Worktree `C:\dev\sukaan-wt\b13-land-web`, branch `spike/b21-ui`. **Nothing is committed.** No API worktree was touched.

## The short version

The sign-in card was a pane of frosted glass over a photograph, with white text and orange accents, and it looked the same in light and dark because nothing in it read a token. It is now a real card: white in light, the kit's dark card in dark, with the kit's ink, lines, navy button and focus ring. The photograph and the brand panel beside it stay, with the navy tokens under them and gold where orange was.

No field, validation, submit, redirect, timer or sentence of copy changed. Every edit is inside a `className` string.

## Closest existing screens, and what was followed

- `app/dashboard/admin/_components/AdminDashboardView.tsx` for the card (`rounded-[10px]`, `border-[color:var(--line)]`, `--ink` / `--ink-2` / `--ink-3` text, `--line-soft` dividers, navy links with `hover:underline`).
- `app/sidebar/_components/SidebarItem.tsx` and `MainSidebar.tsx` for everything that sits on navy: `--ink-on-navy`, `--ink-on-navy-strong`, `var(--navy-deep)` inside a gradient, and white at low alpha for hairlines.
- `components/ui/button.tsx` and `components/ui/input.tsx` for the primary role and the focus ring (`focus-visible:ring-[3px]`, `ring-primary/35` on inputs, `ring-ring/50` on buttons). The sign-in strings now repeat those, not their own.

No new component, no new token, no new CSS. `app/globals.css` is untouched.

## Files changed

| File | What changed |
|---|---|
| `app/auth/sign-in/_components/AuthShell.tsx` | The card, the photograph's veil, the brand panel's accents and muted text |
| `app/auth/sign-in/_components/auth-ui.tsx` | The four alert tints, the field label and icon, the input string, the primary button string |
| `app/auth/sign-in/page.tsx` | The lockout bar, the show-password button, the verification-code box, the two links, the footer strip, the loading fallback |
| `app/auth/invitation/[token]/page.tsx` | Only because it shares the card: its white and emerald text would have vanished on a white card |
| `harness/allowlist.json` | Three entries, one per file that exists on the base ref. The invitation page is new since the base and needs none |

58 lines in, 60 out across the four screens files. Nothing was reformatted.

## Before and after, for what a person would notice

| Where | Before | After |
|---|---|---|
| The card | Glass: white at 8%, blurred, a sheen across the top, 24px corners | `--card` with a `--line` border, 10px corners. White in light, `#142230` in dark |
| Title and subtitle | White, white at 60% | `--ink`, `--ink-2`. The one-off `1.65rem` title size is gone; it is `text-2xl`, the kit's 25px |
| The key chip beside the title | Orange gradient with a glow | The primary role: navy with white in light, the lifted blue with dark ink in dark |
| Email and password boxes | Glass, white text, orange focus ring, 12px corners | The app's own input: `--bg` trough, `--line` border, `--ink` text, navy ring at 3px, 10px corners (`rounded-lg`, as the dashboard's buttons) |
| The Sign in button | Orange gradient, 12px corners | The primary role, exactly as the Button component's default. 10px corners |
| "Forgot password?" and "Resend code" | Orange text | Navy, underlined on hover, as the dashboard's links are |
| Error, sent, lockout alerts | Translucent red, orange, amber with pale tinted text | `--bad-bg`, `--bg`, `--warn-bg` with a border of the same meaning; the title is `--ink`, the body `--ink-2` |
| "You can try again now." | Emerald | `--ink`, semibold. `--good` on `--warn-bg` measures 3.97:1, under 4.5 |
| The verification-code box | Orange-tinted glass | A `--bg` trough with a `--line` border |
| The photograph's veil | Two hard-coded blues, `#002888` and `#0f2847` | `--navy-deep` and `--navy-ink` at the same three opacities. It is a little less purple, and a little darker in dark mode |
| Brand panel: icon chips | Orange gradient, white icon | `--gold` with a `--navy-ink` icon. White on gold is 2.23:1; navy ink on gold is 6.82:1 |
| Brand panel: "24/7", "256-bit", "Multi" | Orange text | White. The kit says gold is never text |
| Brand panel: muted lines | White at 35% to 55%, five different values | `--ink-on-navy`, one value, 6.82:1 on `--navy-deep` |
| Password rules on the invitation page | Emerald when met, faint white when not | `--ink` medium when met, `--ink-3` when not. The tick and the bullet still tell them apart; `--good` on white is 4.37:1 at 11px, so it is not used for the words |

## Dark mode

By the app's one mechanism and nothing else: `lib/theme.ts` sets `body.dark` and `data-theme="dark"`, `globals.css` re-points the tokens under that selector, and the page reads tokens. There is no `dark:` class in what I wrote and no switch on the sign-in page, because the ruling is that the top bar's two segments are the only switch. A person who chose dark and signed out now gets a dark sign-in card; before, the page could not tell.

Rendered and looked at, both themes, at 1366 x 768 and 390 x 844, on a local dev server on a spare port that I stopped afterwards. Computed styles confirmed: card `#ffffff` / `#142230`, title `#1b2733` / `#e9eff5`, button `#00467a` with near-white / `#4a9edc` with `#07151f`.

Screenshots (temporary, not in either repository):
`C:\Users\hp\AppData\Local\Temp\claude\9038ca9e1ad8ef66\c619b5b2-a2cb-452d-8a99-46fb5a1353b2\scratchpad\shots\signin-light-desktop.png`, and beside it `signin-dark-desktop.png`, `signin-light-mobile.png`, `signin-dark-mobile.png`, `signin-light-focus.png`, `signin-dark-focus.png`.

## Labels and focus rings

Every label is kept: `Email`, `Password` and `Verification code` are still `<label for>`, and the show-password button keeps its `aria-label`.

Five controls had no focus style of their own and relied on the browser's default outline. They now carry the Button component's ring: the show-password button, "Resend code", "Forgot password?", and the invitation page's two "sign in" links. The primary button string carries it too, because the invitation page puts that string on a bare `<button>`.

## One thing fixed in passing that is layout, not behaviour

The invitation page puts the shared input string on a bare `<input>`, not on the `Input` component. The string had no width, no border width and no padding of its own, so those two password boxes were narrow, borderless and had their icon sitting on top of the typing. On glass that was a blemish; on a white card the box would have been invisible. The string now carries `w-full border px-3 outline-none`, which the `Input` component already had, and the invitation page adds `pl-10` for the icon, as the sign-in page already did.

**I did not see the invitation form rendered.** It needs the API to accept a token before it shows the form. That change is reasoned from the CSS, not looked at.

## Deliberately not touched

- **Spacing.** The card keeps `p-6` / `sm:p-8` and the form its gaps. The kit's `--pad-card` is 12px 14px, a dashboard tile's padding; no converted screen reads the spacing tokens through `var()`, and a sign-in card at 12px would be a different design, not a conversion.
- **The photograph, the grid overlay, the motion, and all the copy**, including "Enterprise property platform", "256-bit Encryption" and "Sky Nova Tech".
- **White-alpha hairlines and washes on the navy side** (`border-white/10`, `bg-white/10`). That is the sidebar's own idiom on navy and there is no token for it.
- **The card's drop shadow**, a literal `rgba(0,0,0,0.35)`. It sits on a photograph, and the dashboard's shadows are literals too.
- **The headings' serif face.** `globals.css` gives every `h1` to `h6` Playfair; the sign-in title has always had it.
- **`.auth-no-scrollbar` in `globals.css`**: a white-alpha scrollbar on the photograph. Still right.
- **`app/auth/forgot-password`, `reset-password`, `sign-up` and `app/auth/components/`.** They do not use this shell. `SignInHeroPanel.tsx` has 14 orange and white-alpha classes of its own and is the obvious next cheap track; nothing in the app imports it by the sign-in page's route.
- **`app/auth/layout.tsx`.** No colour in it.

## Behavioural bugs found and left

None of these is touched. All are in `app/auth/sign-in/page.tsx`.

1. **The redirect after signing in trusts the address bar.** Both success branches do `window.location.href = searchParams.get("callbackUrl") || "/dashboard/global"` with no check that the value is a path on this site. A link to the sign-in page carrying `callbackUrl=https://somewhere-else` sends a person there the moment their password is accepted, and a `javascript:` value would run in the signed-in page. I did not check whether `proxy.ts` cleans the parameter before the page sees it; the page itself does not. **This is the one that worried me.**
2. **Any "Configuration" error is shown as "Verification code sent".** The page treats Auth.js's generic `Configuration` error as proof that a code went out, with an invented ten-minute expiry. A real misconfiguration or an API that is down would show the same green path, and the person would wait for a code that was never sent.
3. **The lockout bar never drains.** Its width is `lockoutTime / rateLimitInfo.retryAfter`, and the timer rewrites `retryAfter` to the time left on every tick, so the fraction is always 1.
4. **A reload shortens the lockout the page shows.** The timer writes the remaining seconds to `localStorage` each tick but leaves `lockoutTimestamp` at the original moment, so on reload the elapsed time is subtracted a second time. The server still refuses; only the countdown is wrong.
5. **"Code expired" can never appear.** When the code runs out the timer sets `otpTimeLeft` to `null`, and both the message and the input's `disabled` test for a number at or below zero. The countdown simply disappears and the box stays open.

## Checks

- `npx tsc --noEmit`: clean.
- `npx vitest run`: 31 of 31, 6 files.
- `npm run guard`: one violation, `harness/allowlist.json` itself, which is the expected one. The three auth files are reported as allowed.
- The dev server showed Next's own error badge because that worktree has no auth secret configured. One of the messages was the missing secret; I did not open the second one seen in the dark run.

Built by a Claude subagent on Fable 5.2 (`claude-fable-5-2`); reviewed by nobody yet.
