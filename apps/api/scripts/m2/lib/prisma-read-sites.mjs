/*
 * ONE RESOLVER for "which Prisma model, and which database column, does this read-argument key
 * belong to" — shared by ticket 64's sweeps so there is one of it and not five.
 *
 * Ticket 80 (`docs/docs/plans/migration/80-the-orderby-sweeps-resolve-a-site-by-distance.md`) asks
 * for exactly this lifting, because the copies in tickets 57's, 58's, 63's and 68's sweeps each
 * resolve a site by DISTANCE from its delegate call and each therefore drops sites. This module is
 * the resolver those should be moved onto; ticket 64's two sweeps are its first callers.
 *
 * What it does differently from the resolvers it replaces:
 *   - COMMENTS ARE BLANKED FIRST, replaced by spaces with newlines kept, so every byte offset and
 *     line number is exactly what it was. This codebase's comments are full of example queries -
 *     ticket 72's 50-line comment inside `listInvoices` writes out `orderBy: { invoiceDate: "desc" }`
 *     as prose - and swept as text those become phantom sites whose braces unbalance everything after.
 *   - A SITE IS ATTRIBUTED TO ITS ENCLOSING CALL, not to the nearest one within N lines or N
 *     characters: every delegate call is read to its BALANCED end once, and a site is attributed to
 *     the INNERMOST call whose arguments contain it. No window, nothing to tune.
 *   - THE MODEL IS WALKED THROUGH RELATIONS, so a key under `include: { payments: { ... } }` is
 *     judged against FinancialPayment and not against Invoice - i.e. against the right TABLE, which
 *     is what any per-column judgement needs.
 *
 * Usage:
 *   import { buildResolver, listFiles, stripComments } from "./lib/prisma-read-sites.mjs";
 *   const r = buildResolver(fs.readFileSync(schemaPath, "utf8"));
 */
import fs from "node:fs";
import path from "node:path";

export const lowerFirst = (s) => s[0].toLowerCase() + s.slice(1);

/** Every .ts file under `dir`, declaration files excluded, node_modules skipped, sorted. */
export function listFiles(dir) {
  const out = [];
  (function walk(d) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) {
        if (e.name !== "node_modules") walk(p);
      } else if (/\.ts$/.test(e.name) && !/\.d\.ts$/.test(e.name)) out.push(p);
    }
  })(dir);
  return out.sort();
}

/**
 * Blank every line and block comment: spaces instead, newlines kept, so offsets and line numbers
 * are unchanged. String literals are respected, so a `//` inside a string survives.
 */
export function stripComments(text) {
  const out = text.split("");
  let i = 0;
  let q = null;
  const blank = (from, to) => {
    for (let k = from; k < to; k++) if (out[k] !== "\n") out[k] = " ";
  };
  while (i < text.length) {
    const c = text[i];
    if (q) {
      if (c === "\\") i += 2;
      else {
        if (c === q) q = null;
        i++;
      }
      continue;
    }
    if (c === '"' || c === "'" || c === "`") { q = c; i++; continue; }
    if (c === "/" && text[i + 1] === "/") {
      let j = text.indexOf("\n", i);
      if (j === -1) j = text.length;
      blank(i, j);
      i = j;
      continue;
    }
    if (c === "/" && text[i + 1] === "*") {
      let j = text.indexOf("*/", i + 2);
      j = j === -1 ? text.length : j + 2;
      blank(i, j);
      i = j;
      continue;
    }
    i++;
  }
  return out.join("");
}

/** The balanced value starting at `start`: `{`, `[` and `(` are matched, quotes respected. */
export function readValue(text, start) {
  const open = text[start];
  if (open !== "{" && open !== "[" && open !== "(") {
    const m = /^[^,;)\n}]*/.exec(text.slice(start));
    return { value: m[0], end: start + m[0].length };
  }
  let depth = 0;
  let q = null;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === "\\") i++;
      else if (c === q) q = null;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") q = c;
    else if (c === "{" || c === "[" || c === "(") depth++;
    else if (c === "}" || c === "]" || c === ")") {
      depth--;
      if (depth === 0) return { value: text.slice(start, i + 1), end: i + 1 };
    }
  }
  return { value: text.slice(start), end: text.length };
}

export const AGG = new Set(["_min", "_max", "_sum", "_avg"]);
/** Keys that do not change the model context when descended into. */
export const KEEPS_MODEL = new Set(["include", "select", "where", "data", "_count", "orderBy", "cursor", "AND", "OR", "NOT", "some", "every", "none", "is", "isNot"]);

/**
 * Parse a Prisma schema into the lookups the resolver needs, then return the resolver bound to it.
 * `schemaText` is the schema's TEXT, so a caller may append a virtual model for an in-memory plant
 * without editing the file.
 */
export function buildResolver(schemaText) {
  const schema = schemaText.replace(/\r\n/g, "\n");
  const modelNames = new Set([...schema.matchAll(/^model (\w+) \{/gm)].map((m) => m[1]));
  const enumNames = new Set([...schema.matchAll(/^enum (\w+) \{/gm)].map((m) => m[1]));
  const fieldsOf = new Map(); // delegate name -> Map(field -> { type, optional, list, relation, isEnum, column, nativeType })
  const tableOf = new Map(); // delegate name -> database table name
  let textCount = 0;
  let enumFieldCount = 0;
  {
    let delegate = null;
    for (const l of schema.split("\n")) {
      const h = /^model (\w+) \{/.exec(l);
      if (h) {
        delegate = lowerFirst(h[1]);
        fieldsOf.set(delegate, new Map());
        tableOf.set(delegate, h[1]);
        continue;
      }
      if (/^\}/.test(l)) { delegate = null; continue; }
      if (!delegate) continue;
      const map = /^\s*@@map\("([^"]+)"\)/.exec(l);
      if (map) { tableOf.set(delegate, map[1]); continue; }
      const f = /^ {2}(\w+)\s+(\w+)(\?|\[\])?/.exec(l);
      if (!f) continue;
      const relation = modelNames.has(f[2]);
      const isEnum = enumNames.has(f[2]);
      const col = /@map\("([^"]+)"\)/.exec(l);
      // A NATIVE TYPE on a String scalar (@db.VarChar(n), @db.Uuid, @db.Citext, ...) matters to any
      // caller that writes DDL: such a column is NOT `text`, and retyping it to text would be a
      // silent schema change. Recorded here so callers can refuse rather than guess.
      const native = /@db\.(\w+)/.exec(l);
      const entry = {
        type: f[2],
        optional: f[3] === "?",
        list: f[3] === "[]",
        relation,
        isEnum,
        column: col ? col[1] : f[1],
        nativeType: native ? native[1] : null,
      };
      fieldsOf.get(delegate).set(f[1], entry);
      if (entry.type === "String" && !entry.list && !relation) textCount++;
      if (isEnum && !entry.list) enumFieldCount++;
    }
  }

  const field = (model, name) => fieldsOf.get(model)?.get(name);
  const isText = (model, name) => {
    const f = field(model, name);
    return !!f && f.type === "String" && !f.relation && !f.list;
  };
  const textNames = new Set(
    [...fieldsOf.values()].flatMap((m) => [...m].filter(([, f]) => f.type === "String" && !f.relation && !f.list).map(([k]) => k)),
  );
  const textOf = (model) =>
    [...(fieldsOf.get(model) ?? new Map())].filter(([, f]) => f.type === "String" && !f.relation && !f.list).map(([k]) => k);
  const dbNameOf = (model, key) => `${tableOf.get(model) ?? model}.${field(model, key)?.column ?? key}`;

  /** Every delegate call in `text`, each read to its balanced end. */
  function delegateCalls(text) {
    const calls = [];
    for (const d of text.matchAll(/\.(\w+)\s*\.\s*(?:find\w*|aggregate|groupBy|count|update\w*|delete\w*|upsert)\s*\(/g)) {
      if (!fieldsOf.has(d[1])) continue;
      const paren = d.index + d[0].length - 1;
      if (text[paren] !== "(") continue;
      const { value, end } = readValue(text, paren);
      calls.push({ model: d[1], start: paren, end, args: value });
    }
    return calls;
  }

  /** The innermost delegate call whose arguments contain `abs`, or null. */
  function enclosingCall(calls, abs) {
    return calls.filter((c) => c.start < abs && c.end > abs).sort((a, b) => a.end - a.start - (b.end - b.start))[0] ?? null;
  }

  /** The model an argument key at absolute offset `abs` belongs to, walked through relations. */
  function modelAt(call, abs) {
    const rel = abs - call.start;
    const stack = [call.model];
    const re = /([A-Za-z_$][\w$]*)\s*:\s*(\{|\[)|(\{|\[)|(\}|\])|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)/g;
    let m;
    while ((m = re.exec(call.args)) && m.index < rel) {
      const top = stack[stack.length - 1];
      if (m[1]) {
        const f = top ? field(top, m[1]) : undefined;
        if (f && f.relation && !KEEPS_MODEL.has(m[1])) stack.push(lowerFirst(f.type));
        else stack.push(top);
      } else if (m[3]) stack.push(top);
      else if (m[4]) { if (stack.length > 1) stack.pop(); }
    }
    return stack[stack.length - 1] ?? null;
  }

  /** Walk a value's text; return leaf keys as { key, model, via, agg }. */
  function leafKeys(value, model) {
    const leaves = [];
    const stack = [{ model, via: false, agg: false }];
    const re = /([A-Za-z_$][\w$]*)\s*:\s*(\{)?|(\{)|(\})|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)/g;
    let m;
    while ((m = re.exec(value))) {
      const top = stack[stack.length - 1];
      if (m[1]) {
        const key = m[1];
        if (m[2]) {
          const f = top.model ? field(top.model, key) : undefined;
          if (AGG.has(key)) stack.push({ model: top.model, via: top.via, agg: true });
          else if (f && f.relation) stack.push({ model: lowerFirst(f.type), via: top.via || (f.optional && !f.list), agg: false });
          else if (key === "_count") stack.push({ model: null, via: false, agg: false });
          else {
            leaves.push({ key, model: top.model, via: top.via, agg: top.agg });
            stack.push({ model: null, via: false, agg: false });
          }
        } else if (key !== "sort" && key !== "nulls") leaves.push({ key, model: top.model, via: top.via, agg: top.agg });
      } else if (m[3]) stack.push({ model: top.model, via: top.via, agg: top.agg });
      else if (m[4]) { if (stack.length > 1) stack.pop(); }
    }
    return leaves;
  }

  /*
   * THE SECOND ROUTE TO A MODEL, and without it the review's own named site is invisible.
   * `listInvoices` builds its filter on a variable and passes it in later:
   *
   *     const where: Prisma.InvoiceWhereInput = { ... };      // :198
   *     ...
   *     where.OR = [{ invoiceNumber: { contains: search, mode: "insensitive" } }, ...];   // :249
   *     ...
   *     prisma.invoice.findMany({ where, skip, take, ... });  // :257
   *
   * Line 249 is inside NO delegate call, so a resolver that only knows about enclosing calls
   * reports model `null` and never classifies `invoiceNumber` at all. The TypeScript annotation
   * names the model outright, so it is read: `Prisma.<Model><Suffix>` on a declared variable binds
   * that variable's object graph to `<Model>`, and both the declaration's initialiser and every
   * later `variable.path = value` assignment become a ROOT that the model walk can start from.
   * A dotted assignment path is walked too, so `where.tenant = { ... }` roots at Tenant.
   */
  const INPUT_SUFFIX = /^(.*?)(WhereInput|WhereUniqueInput|OrderByWith\w*Input|OrderByInput|ScalarWhereInput|CreateInput|CreateManyInput|UncheckedCreateInput|UpdateInput|UncheckedUpdateInput|UpdateManyMutationInput|FindManyArgs|FindFirstArgs|FindUniqueArgs|AggregateArgs|GroupByArgs|Select|Include|Args)$/;
  function annotatedVars(text) {
    const vars = new Map(); // variable name -> delegate name
    /*
     * An ARRAY of inputs counts too: `const and: Prisma.OwnerInvoiceWhereInput[] = [...]` is how
     * four controllers accumulate an AND list, and the first version of this regex rejected it on
     * the `[]`, which left 18 insensitive sites with no model and 13 ORDERED columns stuck in the
     * by-name-only band. (PR #61's review round, the owner's option C.)
     */
    for (const m of text.matchAll(/(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*:\s*Prisma\.([A-Za-z_$][\w$]*)(\s*\[\s*\])?/g)) {
      const s = INPUT_SUFFIX.exec(m[2]);
      if (!s) continue;
      const delegate = lowerFirst(s[1]);
      if (!fieldsOf.has(delegate)) continue;
      vars.set(m[1], delegate);
    }
    return vars;
  }

  /*
   * A FUNCTION'S RETURN TYPE roots its whole body. `function listWhere(...):
   * Prisma.OwnerInvoiceWhereInput { ... }` is a filter builder whose model is stated once, in the
   * signature, and whose sites sit inside no delegate call at all - the same weakness as the
   * annotated-variable route, one level out.
   */
  function returnTypedFunctions(text) {
    const out = [];
    for (const m of text.matchAll(/\)\s*:\s*Prisma\.([A-Za-z_$][\w$]*)(?:\s*\[\s*\])?\s*\{/g)) {
      const s = INPUT_SUFFIX.exec(m[1]);
      if (!s) continue;
      const delegate = lowerFirst(s[1]);
      if (!fieldsOf.has(delegate)) continue;
      const brace = m.index + m[0].length - 1;
      const { value, end } = readValue(text, brace);
      out.push({ model: delegate, start: brace, end, args: value, from: `return type Prisma.${s[1]}${s[2]}` });
    }
    return out;
  }

  /**
   * Every region of `text` whose object graph is rooted at a known model: each delegate call's
   * arguments, each annotated variable's initialiser, and each assignment into one.
   */
  /*
   * THE THIRD ROUTE: a variable HANDED to a delegate call binds to that call's model, whatever it
   * was declared as. `const where: any = { ... }` then `prisma.auditLog.findMany({ where, ... })`
   * names no Prisma type anywhere, and four controllers build their search that way - including
   * AdminAuditController's four insensitive `contains` filters. The argument key says which input
   * it is, so `where`/`orderBy`/`cursor`/`select`/`include`/`data` bound to an identifier (shorthand
   * or `key: ident`) binds that identifier to the call's model.
   */
  const BINDING_KEYS = new Set(["where", "orderBy", "cursor", "select", "include", "data", "having"]);
  function boundVars(text) {
    const bound = new Map();
    for (const c of delegateCalls(text)) {
      for (const m of c.args.matchAll(/([A-Za-z_$][\w$]*)\s*:\s*([A-Za-z_$][\w$]*)\s*[,}]/g)) {
        if (BINDING_KEYS.has(m[1])) bound.set(m[2], c.model);
      }
      // object shorthand: `{ where, skip, take }`
      for (const m of c.args.matchAll(/[{,]\s*([A-Za-z_$][\w$]*)\s*[,}]/g)) {
        if (BINDING_KEYS.has(m[1])) bound.set(m[1], c.model);
      }
    }
    return bound;
  }

  /*
   * A NAME IS BOUND BY POSITION, NOT PER FILE. `OwnerInvoiceController.ts` declares TWO variables
   * called `and`, one `Prisma.OwnerInvoiceWhereInput[]` at :104 and one
   * `Prisma.OwnerInvoicePaymentWhereInput[]` at :358. A name->model map keyed by name alone keeps
   * whichever was parsed last, and that mis-attributed `invoiceNumber` at :120 to
   * OwnerInvoicePayment - a WRONG table for a measurement that decides DDL. So each annotated
   * declaration is recorded with its offset, and a use resolves against the NEAREST PRECEDING
   * declaration of that name. Not real scope analysis, but it cannot cross a redeclaration.
   */
  function declarationsOf(text, name) {
    const out = [];
    const re = new RegExp(String.raw`(?:const|let|var)\s+${name}\s*:\s*Prisma\.([A-Za-z_$][\w$]*)(?:\s*\[\s*\])?`, "g");
    for (const m of text.matchAll(re)) {
      const s = INPUT_SUFFIX.exec(m[1]);
      if (!s) continue;
      const delegate = lowerFirst(s[1]);
      if (!fieldsOf.has(delegate)) continue;
      out.push({ at: m.index, model: delegate });
    }
    return out;
  }
  const modelForUse = (decls, fallback, at) => {
    const before = decls.filter((d) => d.at < at);
    return before.length ? before[before.length - 1].model : fallback;
  };

  function roots(text) {
    const out = delegateCalls(text).map((c) => ({ model: c.model, start: c.start, end: c.end, args: c.args, from: "delegate-call" }));
    const vars = new Map([...boundVars(text), ...annotatedVars(text)]);
    for (const [name, fallbackDelegate] of vars) {
      const decls = declarationsOf(text, name);
      const delegate = fallbackDelegate;
      // the declaration's own initialiser
      // The annotation is optional here: a variable may be bound by being HANDED to a call
      // (`const where: any = {...}` … `findMany({ where })`), which names no Prisma type at all.
      const decl = new RegExp(`(?:const|let|var)\\s+${name}\\s*(?::[^=;\\n]*)?=\\s*`, "g");
      for (const m of text.matchAll(decl)) {
        const at = m.index + m[0].length;
        if (text[at] !== "{" && text[at] !== "[") continue;
        const { value, end } = readValue(text, at);
        const dm = modelForUse(decls, delegate, m.index + 1);
        out.push({ model: dm, start: at, end, args: value, from: `declaration of ${name}: Prisma.${dm}` });
      }
      /*
       * `name.push({ ... })` into an annotated ARRAY of inputs - how five controllers accumulate an
       * AND list - roots at the array's own model. Without this the sites inside the pushed object
       * sit in no root at all, which is what left OwnerInvoiceController's payment search and
       * PaymentController's three keys unresolved.
       */
      const push = new RegExp(String.raw`\b${name}\s*\.\s*(?:push|unshift)\s*\(\s*`, "g");
      for (const m of text.matchAll(push)) {
        const at = m.index + m[0].length;
        if (text[at] !== "{" && text[at] !== "[") continue;
        const { value, end } = readValue(text, at);
        const pm = modelForUse(decls, delegate, m.index);
        out.push({ model: pm, start: at, end, args: value, from: `push into ${name} (Prisma.${pm})` });
      }
      // every `name.a.b = value` assignment; the dotted path is walked through relations
      const asg = new RegExp(`\\b${name}((?:\\.[A-Za-z_$][\\w$]*)+)\\s*=\\s*`, "g");
      for (const m of text.matchAll(asg)) {
        const at = m.index + m[0].length;
        if (text[at] !== "{" && text[at] !== "[") continue;
        let model = modelForUse(decls, delegate, m.index);
        for (const seg of m[1].split(".").filter(Boolean)) {
          const f = model ? field(model, seg) : undefined;
          if (f && f.relation) model = lowerFirst(f.type);
          else if (!KEEPS_MODEL.has(seg) && f) break; // a scalar: the value under it is an operator object
        }
        const { value, end } = readValue(text, at);
        out.push({ model, start: at, end, args: value, from: `assignment ${name}${m[1]}` });
      }
    }
    out.push(...returnTypedFunctions(text));
    return out;
  }

  /** The model an offset belongs to: innermost root containing it, then the relation walk. */
  function resolveModelAt(rootList, abs) {
    const r = rootList.filter((x) => x.start <= abs && x.end > abs).sort((a, b) => a.end - a.start - (b.end - b.start))[0];
    if (!r) return { model: null, root: null };
    return { model: modelAt(r, abs), root: r };
  }

  /** Is the read that owns this offset paged? Any root containing it carrying skip/take. */
  function pagedAt(rootList, abs, text) {
    const containing = rootList.filter((x) => x.start <= abs && x.end > abs);
    if (!containing.length) return "unknown";
    if (containing.some((x) => /\b(skip|take)\s*:/.test(x.args))) return true;
    /*
     * A filter built on an annotated variable is paged if the CALL it is handed to is. The variable
     * is not in scope here, so the whole file is asked instead: a `skip`/`take` in any delegate
     * call of this file that also mentions the variable. Stated as a measurement of the file, not
     * of the statement, and reported as such.
     */
    for (const r of containing) {
      const m = /^(?:declaration of|assignment) ([A-Za-z_$][\w$]*)/.exec(r.from.replace("declaration of ", "declaration of "));
      const name = m ? m[1].replace(/:.*$/, "") : null;
      if (!name) continue;
      for (const c of delegateCalls(text)) {
        if (new RegExp(`\\b${name}\\b`).test(c.args) && /\b(skip|take)\s*:/.test(c.args)) return true;
      }
    }
    return false;
  }

  return {
    modelNames, enumNames, fieldsOf, tableOf, textCount, enumFieldCount,
    field, isText, textNames, textOf, dbNameOf,
    delegateCalls, enclosingCall, modelAt, leafKeys,
    annotatedVars, roots, resolveModelAt, pagedAt,
  };
}
