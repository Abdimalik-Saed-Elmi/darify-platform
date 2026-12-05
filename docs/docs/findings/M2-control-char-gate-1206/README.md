# Ticket 91 — the control-character gate, proven four ways

**`scripts/check-no-control-characters.mjs`** fails on any control character (every code below 32
except tab, line feed and carriage return) in tracked source and configuration files, excluding
`docs/`, whose captured evidence legitimately holds terminal colour codes. Exit 0 clean, 1 found
(each listed as `file:line`), 2 cannot answer.

## Why it exists

Cause F20: a regex in `apps/api/src/areas/utility/bill-index.ts` held a literal backspace where a word
boundary was meant. A tool collapsed a doubled backslash to one, and a JavaScript string then read the
survivor as 0x08, so that regex alternative could never match. The fault corrupted edits repeatedly
during the programme; F20 is the one that reached `main`. PR #73 removed it, so this gate starts green.

## It contains no escape sequence

A gate for a lost-backslash fault that is itself built from backslash escapes is one more place that
fault can hide. So the gate compares character **codes** and contains **no regular expression and no
backslash in any code line** — checked after writing. Its descriptive comment was itself mangled by
the fault while being written (it read `"\b" became "\b"`, which says nothing) and was repaired by
building the backslashes from `chr(92)`.

## The four arms (outputs beside this file)

| arm | file | result | exit |
|---|---|---|---|
| clean tree, repo root | `arm-1-clean-root.txt` | green across 2719 tracked files | **0** |
| F20's exact shape planted (a regex whose word boundary became 0x08) | `arm-2-planted-root.txt` | red, both backspaces found at line 1 | **1** |
| the same plant, judged from a subdirectory | `arm-3-planted-subdir.txt` | red | **1** |
| plant removed | `arm-4-removed.txt` | green | **0** |

The plant reproduced the real failure rather than an arbitrary control character, as ticket 91 asks.
It was created with `chr(8)`, never with a backslash escape, and removed afterwards; nothing tracked
was left behind.

## CI

Added as a step in `.github/workflows/ci.yml`, beside ticket 81's gate. **GitHub Actions cannot
currently start a job on this account (billing)**, so the step is ready but has not run in CI — every
verdict above is a local exit code, recorded here rather than claimed.
