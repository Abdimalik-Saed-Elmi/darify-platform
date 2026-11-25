#!/usr/bin/env node
// A psql call that can execute more than one statement stops on the first error.
//
// THE FAULT THIS GATE EXISTS FOR, measured on a real PostgreSQL 16.16 on 25 November 2026:
//
//   `psql -f <file>` without ON_ERROR_STOP=1 EXITS 0 WHILE PRINTING `ROLLBACK`.
//
// A 230-line single-transaction DDL file was applied; one statement failed, the whole transaction
// rolled back, and psql still exited 0. Without ON_ERROR_STOP psql reports each error and carries
// on to the next statement, and its exit status is about whether psql itself finished, not about
// whether the SQL did anything. A CI step applying SQL that way reports success on a total no-op.
// It is the same fault family as a gate that is green because it ran nothing.
//
// WHAT IT DOES
//   1. DERIVES the file list - it carries none. It walks the workflows directory recursively and
//      takes every *.yml / *.yaml entry.
//   2. Finds every `run:` key by its line shape (block scalar `|` / `>`, or an inline value with
//      its continuation lines) and lexes the script as shell: quotes, `\` continuations, comments,
//      `$( )`, backticks, `<( )`, `${{ }}`, heredocs, and the separators ; & && || | ( ) newline.
//      No YAML library and no shell: it runs before anything is installed.
//   3. A psql INVOCATION is a simple command holding a word that is exactly `psql` or ends in
//      `/psql`, at ANY position - so `sudo -u postgres psql`, `docker exec db psql`,
//      `timeout 30 psql` are all seen, and so is `which psql` (classed below as taking no SQL).
//      Command substitutions are lexed as scripts of their own. A quoted string or a heredoc body
//      belonging to a command that is NOT psql is lexed as a script too, so `bash -c "psql -f x"`
//      and `bash <<'EOF' ... psql -f x ... EOF` are seen. That errs toward demanding:
//      `echo "run psql -f x.sql"` is a finding. Reword the message or carry the flag.
//   4. An invocation CAN EXECUTE MORE THAN ONE STATEMENT when any of these holds:
//        - it has a -f / --file (in any spelling: `-f x`, `-fx`, `--file=x`, `--file x`, or
//          inside a short cluster such as `-qf x`);
//        - it has a -c / --command whose text contains a `;` (also inside a cluster: `-tAc`);
//        - it has a -c whose text is not a literal (it holds an unquoted or double-quoted `$` or
//          a backtick), because what cannot be read cannot be shown to be one statement;
//        - it has more than one -c (psql runs each and carries on past a failed one);
//        - its input arrives on stdin: a pipe into it, a heredoc, a here-string, or a `<` file.
//      Such an invocation must carry ON_ERROR_STOP, or it is a FAILURE naming the workflow file,
//      the line and the invocation.
//
// THE SPELLINGS OF ON_ERROR_STOP THAT ARE ACCEPTED - and why only these
//      -v ON_ERROR_STOP=1          -vON_ERROR_STOP=1         (or inside a cluster: -qv ON_...)
//      --set=ON_ERROR_STOP=1       --set ON_ERROR_STOP=1
//      --variable=ON_ERROR_STOP=1  --variable ON_ERROR_STOP=1
//   These three options are one option in psql (-v, --set and --variable are synonyms) and they
//   are the only way to set a psql variable from the command line. The value may be 1, on, true
//   or yes, in any letter case; the name must be exactly ON_ERROR_STOP, because psql variable
//   names are case-sensitive and `on_error_stop=1` sets a different, meaningless variable.
//   The LAST setting on the command line decides, as it does in psql: `-v ON_ERROR_STOP=1
//   -v ON_ERROR_STOP=0` is a failure. `-v ON_ERROR_STOP` with no `=` UNSETS the variable in psql
//   and is a failure. A value that is not a literal (`ON_ERROR_STOP=$X`) is a failure. The flag
//   must be on the SAME invocation: one on a neighbouring psql call covers nothing.
//
//   REFUSED, each for a reason:
//   - PGOPTIONS, or any other environment variable. There is no environment equivalent to
//     justify. ON_ERROR_STOP is a variable of the psql CLIENT; PGOPTIONS carries SERVER settings
//     (GUCs) to the backend, and the backend has no such setting. psql reads no environment
//     variable for it. Accepting PGOPTIONS here would be accepting a spelling that does nothing.
//   - ~/.psqlrc or $PSQLRC carrying `\set ON_ERROR_STOP on`. It works in psql, but it is a file
//     outside the workflow, switched off by -X, and invisible to the reader of the step.
//   - `\set ON_ERROR_STOP on` as the first line of a heredoc or of the -f file. It works too, but
//     this gate does not read SQL, and a rule that depends on the first line of another file is a
//     rule nobody can check by reading the step. Put it on the command line.
//   - psql's shorter truthy spellings (unique prefixes such as `t` or `y`, and the empty value).
//     psql takes them; a reader should not have to know that.
//
// THE STATED EXEMPTION - stated, not silent
//   A psql call with exactly ONE -c whose text is a literal containing no `;`, and with no -f and
//   no stdin input, is NOT a finding, with or without ON_ERROR_STOP. The real instance is
//   ci.yml's `psql "$DATABASE_URL" -tAc 'SHOW server_version'`. The reasoning: one statement
//   cannot half-happen. There is no second statement for psql to carry on to after an error, so
//   there is nothing ON_ERROR_STOP would stop; the statement either ran or psql has nothing to
//   show, and that step captures the value and range-checks it under `set -euo pipefail`, so an
//   empty answer fails closed. The exemption is about the COUNT of statements, which this gate
//   can read, and not about the statement being read-only, which it cannot judge. Any `;` ends
//   the exemption, a trailing one included: `-c 'SELECT 1;'` must carry the flag or lose the `;`.
//   Also not a finding, and reported as `no-sql-input`: a psql word with no -c, no -f and no
//   stdin input - `psql --version`, `which psql`, `command -v psql`. It executes no SQL.
//
// THE RULE'S REACH, AS A MEASUREMENT (25 November 2026, the tree as it stood)
//   1 workflow file scanned (.github/workflows/ci.yml - the only one there is), 22 `run:` blocks
//   read (20 before this gate's own two steps were added), 2 psql invocations found, 1 of them
//   able to execute more than one statement, 0 failures:
//     ci.yml:152  psql "$DATABASE_URL" -tAc 'SHOW server_version'        exempt-single-statement
//     ci.yml:166  psql -v ON_ERROR_STOP=1 "$DATABASE_URL" -f ...sql      stops
//   So the rule's live reach today is ONE invocation, and it was already correct: this gate
//   found no defect. It exists for the next psql call, not for these two.
//   The same count is taken a second way, by a plain word search over the run blocks, and every
//   line that search finds must lie inside a lexed invocation or a comment (see CANNOT RUN
//   below). Every run prints the live figures in the JSON report (`workflow_files_scanned`,
//   `run_blocks_read`, `invocations_found`); the numbers in this comment are a dated reading,
//   not the rule.
//
//   WHAT IT CANNOT SEE - the rule does not cover these, and does not claim to:
//   - a psql call inside a shell script, a Makefile target or a package.json script that a
//     workflow invokes (`run: ./scripts/migrate.sh`, `run: pnpm db:apply`). Only the text of the
//     `run:` block is read; nothing it calls is followed.
//   - a psql call inside an action (`uses:`), a composite action's action.yml, a reusable
//     workflow outside the workflows directory, or a container's entrypoint.
//   - a psql binary reached through a variable (`$PSQL -f x`), an alias, a function or another
//     name; and SQL applied by anything that is not psql (prisma, a driver, pg_restore).
//   - a `run` key written in YAML flow style (`{ run: ... }`) or built by an anchor/alias, and a
//     script in a key that is not `run:` (`with: script:`).
//   - a folded (`>`) run block is read with its line breaks as spaces, which is what YAML does
//     for equally indented lines; more-indented lines inside one are not treated specially.
//   - whether the -f file itself issues `\set ON_ERROR_STOP off`, and whether a single -c is
//     read-only.
//   psql's documentation says a failed -c already gives a non-zero exit without ON_ERROR_STOP;
//   that was NOT measured here, so the `;` rule for -c is deliberately stricter than it may need
//   to be. The -f fault above WAS measured.
//
// VERDICT
//   Exit 0 = every psql invocation that can execute more than one statement carries
//            ON_ERROR_STOP in an accepted spelling. Zero invocations is a pass, and says so.
//   Exit 1 = at least one psql call can swallow a rollback. Each failure names the workflow
//            file, the line and the invocation.
//   Exit 2 = the gate COULD NOT RUN: the workflows directory missing or not a directory, a
//            workflow file unreadable, no workflow file found at all, or a `psql` word in a run
//            block that the lexer could not account for as an invocation or a comment. Never 0,
//            and never 1 - 1 means "a psql call can swallow a rollback" and a gate that could not
//            look has not found that.
//
// The verdict goes to the exit code AND to a JSON report on stdout; the human lines go to stderr,
// so no verdict ever has to be read out of prose. The two agree by construction: the report
// carries `exit_code`, and the process exits with that same value - 0 iff pass:true, 1 iff
// ran:true and pass:false, 2 iff ran:false. `--json` is accepted and changes nothing; the JSON is
// always written.
//
// The input can be pointed elsewhere for the prover: WORKFLOWS_DIR.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { resolve, dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const GATE = "psql-stops-on-error";
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const WORKFLOWS = process.env.WORKFLOWS_DIR ?? resolve(ROOT, ".github", "workflows");
const CANNOT_RUN_EXIT = 2;

function cannotRun(why) {
  process.stdout.write(
    JSON.stringify(
      { gate: GATE, pass: false, ran: false, exit_code: CANNOT_RUN_EXIT, why },
      null,
      2,
    ) + "\n",
  );
  process.stderr.write(`${GATE}: CANNOT RUN - ${why}\n`);
  process.exit(CANNOT_RUN_EXIT);
}

// ---- the inputs --------------------------------------------------------------------------------
const WORKFLOW_FILE = /\.ya?ml$/i;
const workflowFiles = [];
try {
  if (!statSync(WORKFLOWS).isDirectory()) throw new Error("not a directory");
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      // Taken by NAME, not by entry type: a *.yml that is not a readable file must stop the gate
      // below rather than be skipped here.
      if (WORKFLOW_FILE.test(entry.name)) workflowFiles.push(full);
      else if (entry.isDirectory()) walk(full);
    }
  };
  walk(WORKFLOWS);
} catch (e) {
  cannotRun(`cannot read the workflows directory ${WORKFLOWS}: ${e.message}`);
}
workflowFiles.sort();
if (workflowFiles.length === 0)
  cannotRun(`no workflow file (*.yml / *.yaml) found under ${WORKFLOWS}`);

// ---- the YAML side: every `run:` block, with the file line each of its lines came from ---------
const RUN_KEY = /^(\s*)(-\s+)?run\s*:(?:\s+(.*))?$/;
const BLOCK_SCALAR = /^([|>])[+\-0-9]*\s*(#.*)?$/;
const FOLD = "\u0001"; // a folded line break: whitespace to the shell, a line to the counter
const indentOf = (line) => line.length - line.trimStart().length;

function runBlocksOf(lines) {
  const blocks = [];
  for (let i = 0; i < lines.length; i++) {
    const m = RUN_KEY.exec(lines[i]);
    if (!m) continue;
    const keyIndent = m[1].length + (m[2]?.length ?? 0);
    const value = (m[3] ?? "").trim();
    let j = i + 1;
    while (j < lines.length && (lines[j].trim() === "" || indentOf(lines[j]) > keyIndent)) j++;
    while (j > i + 1 && lines[j - 1].trim() === "") j--;
    const block = BLOCK_SCALAR.exec(value);
    let body, startLine, folded;
    if (block) {
      body = lines.slice(i + 1, j);
      startLine = i + 2;
      folded = block[1] === ">";
    } else {
      const quoted = /^(["'])(.*)\1\s*$/.exec(value);
      body = [quoted ? quoted[2] : value, ...lines.slice(i + 1, j)];
      startLine = i + 1;
      folded = true;
    }
    let text = "";
    for (let k = 0; k < body.length; k++) {
      if (k > 0) text += folded && body[k].trim() !== "" && body[k - 1].trim() !== "" ? FOLD : "\n";
      text += body[k];
    }
    blocks.push({ text, startLine, endLine: startLine + body.length - 1 });
    i = j - 1;
  }
  return blocks;
}

// ---- the shell side ----------------------------------------------------------------------------
/** A word that is exactly `psql`, or a path ending in `/psql`. */
const isPsqlWord = (word) => word === "psql" || word.endsWith("/psql");
/** The same question asked of raw text, for the second count and for what is worth re-lexing. */
const PSQL_MENTION = /(?<![\w.$-])psql(?![\w./-])/;
const countLines = (s) => {
  let n = 0;
  for (const ch of s) if (ch === "\n" || ch === FOLD) n++;
  return n;
};

/** Index of the `)` closing a `(` opened just before `from`; the text's length if unclosed. */
function matchParen(text, from) {
  let depth = 1;
  for (let i = from; i < text.length; i++) {
    const c = text[i];
    if (c === "\\") i++;
    else if (c === "'") {
      const j = text.indexOf("'", i + 1);
      i = j === -1 ? text.length : j;
    } else if (c === '"') i = endOfDouble(text, i + 1);
    else if (c === "(") depth++;
    else if (c === ")" && --depth === 0) return i;
  }
  return text.length;
}
/** Index of the `"` closing a double quote whose content starts at `from`. */
function endOfDouble(text, from) {
  for (let i = from; i < text.length; i++) {
    const c = text[i];
    if (c === "\\") i++;
    else if (c === "$" && text[i + 1] === "(") i = matchParen(text, i + 2);
    else if (c === "`") {
      const j = text.indexOf("`", i + 1);
      i = j === -1 ? text.length : j;
    } else if (c === '"') return i;
  }
  return text.length;
}

/**
 * Lex one script. `found` collects { invocations, commentLines }. Every command substitution is
 * lexed at once as a script of its own; quoted strings and heredoc bodies are lexed afterwards,
 * and only when their command is not itself psql (psql's are SQL, not shell).
 */
function scan(text, startLine, found) {
  const commands = [];
  const pendingHeredocs = [];
  let line = startLine;
  let tok = null;
  const newCmd = (pipedIn) => ({
    tokens: [],
    pipedIn,
    heredocs: [],
    hereString: false,
    stdinRedirect: false,
    endLine: line,
  });
  let cmd = newCmd(false);
  const startTok = () => (tok ??= { value: "", line, dynamic: false, quoted: [] });
  const add = (s) => {
    startTok().value += s;
  };
  const endTok = () => {
    if (tok) cmd.tokens.push(tok);
    tok = null;
  };
  const endCmd = (nextIsPipedInto) => {
    endTok();
    if (cmd.tokens.length > 0) {
      cmd.endLine = line;
      commands.push(cmd);
      cmd = newCmd(nextIsPipedInto);
    } else if (nextIsPipedInto) cmd.pipedIn = true;
  };
  /** A `$( )`, backtick or `<( )` body: a script that always runs. */
  const substitution = (inner, whole) => {
    scan(inner, line, found);
    startTok().dynamic = true;
    tok.value += whole;
    line += countLines(whole);
  };
  /** Text taken whole into the current word, marked as not a literal. */
  const opaque = (whole) => {
    startTok().dynamic = true;
    tok.value += whole;
    line += countLines(whole);
  };

  let i = 0;
  while (i < text.length) {
    const c = text[i];
    const next = text[i + 1];
    if (c === "\r") {
      i++;
    } else if (c === "\\") {
      if (next === "\n" || next === FOLD) {
        line++;
        i += 2; // a continuation: the command goes on
      } else if (next === "\r" && text[i + 2] === "\n") {
        line++;
        i += 3;
      } else {
        add(next ?? "");
        i += 2;
      }
    } else if (c === "'") {
      let j = text.indexOf("'", i + 1);
      if (j === -1) j = text.length;
      const content = text.slice(i + 1, j);
      startTok().quoted.push({ text: content, line });
      tok.value += content;
      line += countLines(content);
      i = j + 1;
    } else if (c === '"') {
      const j = endOfDouble(text, i + 1);
      const content = text.slice(i + 1, j);
      startTok();
      // Substitutions inside the quotes run; lex each, and blank it out of the quoted text so it
      // is not found a second time when that text is lexed as a script.
      let blanked = "";
      let at = line;
      for (let k = 0; k < content.length; k++) {
        const ch = content[k];
        if (ch === "\\") {
          const pair = content.slice(k, k + 2);
          blanked += pair;
          at += countLines(pair);
          k++;
          continue;
        }
        let end = -1;
        let inner = "";
        if (ch === "$" && content[k + 1] === "(") {
          end = matchParen(content, k + 2);
          inner = content.slice(k + 2, end);
        } else if (ch === "`") {
          end = content.indexOf("`", k + 1);
          if (end === -1) end = content.length;
          inner = content.slice(k + 1, end);
        }
        if (end !== -1) {
          scan(inner, at, found);
          const whole = content.slice(k, end + 1);
          blanked += whole.replace(/[^\n\u0001]/g, "_");
          at += countLines(whole);
          tok.dynamic = true;
          k = end;
          continue;
        }
        if (ch === "$") tok.dynamic = true;
        if (ch === "\n" || ch === FOLD) at++;
        blanked += ch;
      }
      tok.quoted.push({ text: blanked, line });
      tok.value += content;
      line += countLines(content);
      i = j + 1;
    } else if (c === "$" && next === "{" && text[i + 2] === "{") {
      let j = text.indexOf("}}", i);
      j = j === -1 ? text.length : j + 2;
      opaque(text.slice(i, j));
      i = j;
    } else if (c === "$" && next === "(") {
      const j = matchParen(text, i + 2);
      substitution(text.slice(i + 2, j), text.slice(i, j + 1));
      i = j + 1;
    } else if (c === "$" && next === "{") {
      let j = text.indexOf("}", i);
      j = j === -1 ? text.length : j + 1;
      opaque(text.slice(i, j));
      i = j;
    } else if (c === "$") {
      opaque(c);
      i++;
    } else if (c === "`") {
      let j = text.indexOf("`", i + 1);
      if (j === -1) j = text.length;
      substitution(text.slice(i + 1, j), text.slice(i, j + 1));
      i = j + 1;
    } else if ((c === "<" || c === ">") && next === "(") {
      const j = matchParen(text, i + 2);
      substitution(text.slice(i + 2, j), text.slice(i, j + 1));
      i = j + 1;
    } else if (c === "<") {
      if (text.startsWith("<<<", i)) {
        endTok();
        cmd.hereString = true;
        i += 3;
      } else if (next === "<") {
        endTok();
        i += 2;
        if (text[i] === "-") i++;
        while (text[i] === " " || text[i] === "\t") i++;
        let delim = "";
        while (i < text.length && !/[\s;|&<>()\u0001]/.test(text[i])) delim += text[i++];
        delim = delim.replace(/["'\\]/g, "");
        pendingHeredocs.push({ delim, cmd });
      } else if (next === "&") {
        add("<&");
        i += 2;
      } else {
        endTok();
        cmd.stdinRedirect = true;
        i++;
      }
    } else if (c === ">") {
      add(">");
      i++;
      if (text[i] === ">") add(text[i++]);
      if (text[i] === "&") add(text[i++]);
    } else if (c === "&") {
      if (next === ">") {
        add("&>");
        i += 2;
      } else {
        endCmd(false);
        i += next === "&" ? 2 : 1;
      }
    } else if (c === "|") {
      if (next === "|") {
        endCmd(false);
        i += 2;
      } else {
        endCmd(true); // the next command reads this one's output on stdin
        i += next === "&" ? 2 : 1;
      }
    } else if (c === ";" || c === "(" || c === ")") {
      endCmd(false);
      i++;
    } else if (c === FOLD) {
      endTok();
      line++;
      i++;
    } else if (c === "\n") {
      endCmd(false);
      line++;
      i++;
      while (pendingHeredocs.length > 0) {
        const h = pendingHeredocs.shift();
        const bodyLine = line;
        let body = "";
        while (i < text.length) {
          let j = text.indexOf("\n", i);
          if (j === -1) j = text.length;
          const l = text.slice(i, j);
          i = Math.min(j + 1, text.length);
          line++;
          // Trimmed, because the YAML indentation is still on the terminator's line here.
          if (l.trim() === h.delim) break;
          body += l + "\n";
        }
        h.cmd.heredocs.push({ text: body, line: bodyLine, endLine: line - 1 });
      }
    } else if (c === " " || c === "\t") {
      endTok();
      i++;
    } else if (c === "#" && tok === null) {
      let j = i;
      while (j < text.length && text[j] !== "\n" && text[j] !== FOLD) j++;
      if (PSQL_MENTION.test(text.slice(i, j))) found.commentLines.add(line);
      i = j;
    } else {
      add(c);
      i++;
    }
  }
  endCmd(false);

  for (const command of commands) {
    const at = command.tokens.findIndex((t) => isPsqlWord(t.value));
    const lexQuoted = (upTo) => {
      for (const t of command.tokens.slice(0, upTo))
        for (const q of t.quoted) if (PSQL_MENTION.test(q.text)) scan(q.text, q.line, found);
    };
    if (at === -1) {
      lexQuoted(command.tokens.length);
      for (const h of command.heredocs) if (PSQL_MENTION.test(h.text)) scan(h.text, h.line, found);
      continue;
    }
    lexQuoted(at);
    found.invocations.push(judge(command, at));
  }
}

// ---- the judgement of one invocation -----------------------------------------------------------
const SHORT_FILE = "f";
const SHORT_COMMAND = "c";
const SHORT_VARIABLE = "v";
const SHORT_OPTIONS_TAKING_A_VALUE = "cdfFhLopPRTUv";
const LONG_OPTIONS_TAKING_A_VALUE = new Set([
  "command",
  "dbname",
  "file",
  "field-separator",
  "host",
  "log-file",
  "output",
  "port",
  "pset",
  "record-separator",
  "table-attr",
  "username",
  "set",
  "variable",
]);
const LONG_FILE = new Set(["file"]);
const LONG_COMMAND = new Set(["command"]);
const LONG_VARIABLE = new Set(["set", "variable"]);
const STOP_NAME = "ON_ERROR_STOP";
const STOP_TRUE = new Set(["1", "on", "true", "yes"]);

function judge(command, at) {
  const args = command.tokens.slice(at + 1);
  const files = [];
  const commands = [];
  let stop = null; // the last ON_ERROR_STOP setting on the line, as psql reads it
  const setVariable = (text, dynamic, spelling) => {
    const eq = text.indexOf("=");
    const name = eq === -1 ? text : text.slice(0, eq);
    if (name !== STOP_NAME) return;
    const value = eq === -1 ? null : text.slice(eq + 1);
    const on = value !== null && !dynamic && STOP_TRUE.has(value.toLowerCase());
    stop = {
      on,
      spelling: `${spelling}${eq === -1 ? " (no value: this UNSETS it)" : "=" + value}`,
    };
  };
  for (let k = 0; k < args.length; k++) {
    const a = args[k].value;
    if (a === "--") break;
    if (a.startsWith("--")) {
      const eq = a.indexOf("=");
      const name = eq === -1 ? a.slice(2) : a.slice(2, eq);
      if (!LONG_OPTIONS_TAKING_A_VALUE.has(name)) continue;
      const holder = eq === -1 ? args[++k] : args[k];
      const value = eq === -1 ? (holder?.value ?? "") : a.slice(eq + 1);
      const dynamic = holder?.dynamic ?? false;
      if (LONG_FILE.has(name)) files.push(value);
      else if (LONG_COMMAND.has(name)) commands.push({ text: value, dynamic });
      else if (LONG_VARIABLE.has(name))
        setVariable(value, dynamic, `--${name}${eq === -1 ? " " : "="}${STOP_NAME}`);
    } else if (a.startsWith("-") && a.length > 1) {
      for (let ci = 1; ci < a.length; ci++) {
        const ch = a[ci];
        if (!SHORT_OPTIONS_TAKING_A_VALUE.includes(ch)) continue;
        const attached = a.slice(ci + 1);
        const holder = attached === "" ? args[++k] : args[k];
        const value = attached === "" ? (holder?.value ?? "") : attached;
        const dynamic = holder?.dynamic ?? false;
        if (ch === SHORT_FILE) files.push(value);
        else if (ch === SHORT_COMMAND) commands.push({ text: value, dynamic });
        else if (ch === SHORT_VARIABLE)
          setVariable(value, dynamic, `-v${attached === "" ? " " : ""}${STOP_NAME}`);
        break;
      }
    }
  }

  const inputs = [];
  if (files.length > 0) inputs.push(`-f/--file (${files.join(", ")})`);
  if (commands.length > 1) inputs.push(`${commands.length} -c/--command options`);
  if (commands.some((c) => c.text.includes(";"))) inputs.push("a -c/--command containing `;`");
  if (commands.some((c) => c.dynamic && !c.text.includes(";")))
    inputs.push("a -c/--command whose text is not a literal");
  if (command.pipedIn) inputs.push("stdin from a pipe");
  if (command.heredocs.length > 0) inputs.push("stdin from a heredoc");
  if (command.hereString) inputs.push("stdin from a here-string");
  if (command.stdinRedirect) inputs.push("stdin redirected from a file");

  const multi = inputs.length > 0;
  const stops = stop !== null && stop.on;
  const verdict = !multi
    ? commands.length === 1
      ? "exempt-single-statement"
      : "no-sql-input"
    : stops
      ? "stops"
      : "FINDING";
  let last = command.endLine;
  for (const h of command.heredocs) last = Math.max(last, h.endLine);
  return {
    line: command.tokens[at].line,
    span: [command.tokens[0].line, last],
    can_execute_more_than_one_statement: multi,
    inputs,
    on_error_stop: stops,
    on_error_stop_spelling: stop?.spelling ?? null,
    verdict,
  };
}

// ---- the sweep ---------------------------------------------------------------------------------
const files = [];
const invocations = [];
const failures = [];
const unaccounted = [];
let runBlocksRead = 0;

for (const file of workflowFiles) {
  let text;
  try {
    text = readFileSync(file, "utf8");
  } catch (e) {
    cannotRun(`cannot read the workflow file ${file}: ${e.message}`);
  }
  const shown = relative(WORKFLOWS, file).split(sep).join("/");
  const lines = text.split("\n").map((l) => l.replace(/\r$/, ""));
  const blocks = runBlocksOf(lines);
  runBlocksRead += blocks.length;
  const found = { invocations: [], commentLines: new Set() };
  for (const b of blocks) scan(b.text, b.startLine, found);
  found.invocations.sort((a, b) => a.line - b.line);

  // The second count, by other means: every line of a run block that says `psql` as a word must
  // be inside an invocation's span or be a comment. One that is neither is a line this gate did
  // not understand, and it does not get to pass over it.
  let mentionLines = 0;
  for (const b of blocks) {
    for (let n = b.startLine; n <= b.endLine; n++) {
      const l = lines[n - 1] ?? "";
      if (!PSQL_MENTION.test(l)) continue;
      mentionLines += 1;
      const covered =
        found.commentLines.has(n) ||
        found.invocations.some((v) => n >= v.span[0] && n <= v.span[1]);
      if (!covered) unaccounted.push({ file: shown, line: n, text: l.trim() });
    }
  }

  for (const v of found.invocations) {
    const invocation = (lines[v.line - 1] ?? "").trim();
    const { span, ...judged } = v;
    invocations.push({ file: shown, invocation, ...judged });
    if (v.verdict === "FINDING") {
      failures.push({
        file: shown,
        line: v.line,
        invocation,
        kind: "no-on-error-stop",
        inputs: v.inputs,
        fault:
          `this psql call can execute more than one statement (${v.inputs.join("; ")}) and ` +
          (v.on_error_stop_spelling
            ? `its ON_ERROR_STOP setting is not on (${v.on_error_stop_spelling}). `
            : `does not carry ON_ERROR_STOP. `) +
          `Without it psql carries on past a failed statement and exits 0 on a rolled-back ` +
          `transaction. Add -v ON_ERROR_STOP=1 to this invocation: ${invocation}`,
      });
    }
  }
  files.push({
    file: shown,
    run_blocks: blocks.length,
    invocations: found.invocations.length,
    psql_mention_lines_in_run_blocks: mentionLines,
  });
}

if (unaccounted.length > 0)
  cannotRun(
    `${unaccounted.length} line(s) in a run block say \`psql\` and are neither a psql invocation ` +
      `this gate lexed nor a comment, so it cannot answer for them: ` +
      unaccounted.map((u) => `${u.file}:${u.line} [${u.text}]`).join("; "),
  );

const pass = failures.length === 0;
const exitCode = pass ? 0 : 1;
process.stdout.write(
  JSON.stringify(
    {
      gate: GATE,
      pass,
      ran: true,
      exit_code: exitCode,
      workflows_dir: WORKFLOWS,
      workflow_files_scanned: files.length,
      run_blocks_read: runBlocksRead,
      invocations_found: invocations.length,
      invocations_that_can_execute_more_than_one_statement: invocations.filter(
        (v) => v.can_execute_more_than_one_statement,
      ).length,
      accepted_spellings: [
        "-v ON_ERROR_STOP=<1|on|true|yes>",
        "--set=ON_ERROR_STOP=<1|on|true|yes>",
        "--variable=ON_ERROR_STOP=<1|on|true|yes>",
      ],
      out_of_reach: [
        "psql inside a script, Makefile or package.json script the workflow invokes",
        "psql inside an action, a composite action or a container entrypoint",
        "psql reached through a variable, alias or function; SQL applied by anything not psql",
        "a run key in YAML flow style, or a script in a key that is not run:",
      ],
      files,
      invocations,
      failures,
    },
    null,
    2,
  ) + "\n",
);
for (const v of invocations)
  process.stderr.write(
    `${GATE}: invocation - ${v.file}:${v.line} [${v.verdict}] ${v.invocation}\n`,
  );
for (const f of failures) process.stderr.write(`${GATE}: ${f.file}:${f.line}: ${f.fault}\n`);
process.stderr.write(
  `${GATE}: ${pass ? "PASS" : "FAIL"} - ${files.length} workflow file(s), ${runBlocksRead} run block(s) read, ` +
    `${invocations.length} psql invocation(s) found` +
    `${invocations.length === 0 ? " (nothing to judge: the rule held vacuously)" : ""}, ` +
    `${failures.length} failure(s)\n`,
);
process.exit(exitCode);
