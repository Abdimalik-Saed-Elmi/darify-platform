# How the owner and Claude Code exchange work

Written 13 November 2026, to replace copying terminal output by hand.
Amended 14 November 2026: `TO-OWNER.md` now opens with the running state.

Claude (the design authority, in the Claude app) can **read and write this folder directly**
while the owner's desktop app is connected. Nothing needs to be pasted between them any
more. Two files carry the whole conversation.

---

## The two files

| File | Written by | Read by |
|---|---|---|
| `docs/owner/TO-OWNER.md` | Claude Code, at the end of every run | Claude |
| `docs/owner/FROM-OWNER.md` | Claude, after reading the above | Claude Code, at the start of every run |

Each is **replaced**, not appended. The history lives in git, and in the progress logs.

---

## The loop

1. Claude Code finishes a piece of work and **overwrites `TO-OWNER.md`**.
2. The owner says one word to Claude: **"update"**.
3. Claude reads `TO-OWNER.md` here, reads whatever else it needs from this folder, and
   **overwrites `FROM-OWNER.md`** with its rulings.
4. The owner says one line to Claude Code: **"read docs/owner/FROM-OWNER.md"**.
5. Claude Code carries out the rulings, writes them into the record as it does today, and
   goes back to step 1.

Nothing is copied by hand in either direction.

---

## What `TO-OWNER.md` must contain

Keep it to **one page**. It is not a log; the progress log is the log. Six sections, in
this order, and nothing else.

The first two are the running state. They are rewritten every time and answer "where are
we" without anyone reading the history.

### 1. Where we are
Five lines or fewer: what the system does today, the two branch tips, and whether the demo
is up and whether it is clean.

### 2. What is next
The three or four things that should happen next, in order, each with its measured cost or
the words "not measured". This is the plan, not a wish list: if something has been on it
for three runs without moving, say so.

The next four are the delta since the last run.

### 3. Landed
One line per item. The branch tips with their commit hashes, and the gate results as one
line: tsc, unit tests, business-day, live database, golden master.

### 4. Decisions waiting
The thing that actually needs the owner. For each one:

- the question in one sentence, in plain words, no identifiers;
- the options, with the recommendation **first** and marked;
- **what it costs**, measured, not guessed — and if it has not been measured, say so in
  those words;
- what breaks if it is left undecided.

A decision with no cost attached is not ready to be decided.

**When a ruling came with a condition, and the condition turns out to be false, that is a
decision waiting — not a footnote.** Say plainly that the condition failed, so the owner
knows the ruling that rested on it has to be made again.

### 5. Found, not fixed
Defects and findings, each with its severity and whether it is in anyone's path today.
When the same fault is found in a third place, stop listing instances and name the family.

### 6. What only the owner can supply
Facts no agent can discover: real plan numbers, contact details, a corrected logo, what
actually happened on a live site.

---

## What `FROM-OWNER.md` contains

The rulings, numbered, each with its reason in one line. Where a ruling says "with the
ledger review", that review is independent — by an agent that did not write the code.

Claude Code records the rulings word for word in `docs/questions/`, as it does today.

---

## Rules that still hold

- **The existing structure is the law.** Only ideas are added, not restructuring.
- **One orchestrator with subagents**, the orchestrator issuing the commands. Start it on
  Opus, not Fable; Fable is for money code and Property Management files only.
- A question goes in `TO-OWNER.md` only when it involves money, is irreversible,
  contradicts an ADR, or is a difference a user would notice. Everything else takes the
  smaller safe option and one line in `RUN-DECISIONS.md`.
- Independent review before landing anything that touches money.
- Commit early and push. A stop at any moment must lose nothing.

---

## If the desktop app is not connected

Claude cannot reach this folder, and the old way applies: the owner pastes `TO-OWNER.md`
into the chat, and pastes Claude's rulings back. That is why `TO-OWNER.md` is one page —
so that pasting it is cheap when it has to happen.
