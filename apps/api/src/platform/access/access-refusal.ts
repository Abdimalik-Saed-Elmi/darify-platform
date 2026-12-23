/**
 * The four layers of permission and their four refusals (Plan p.27; brief 9 E; contract §4).
 * Platform: imports nothing. Each layer has its own code, because each leads to a different action
 * ("buy it, ask someone, or you cannot"), and collapsing them produces support tickets nobody can sort.
 *
 * | layer | question                              | decided by                 | code                        | status |
 * |-------|---------------------------------------|----------------------------|-----------------------------|--------|
 * | 1     | Has this Company bought the Module?   | Sukaan (platform staff)    | MODULE_DISABLED             | 403    |
 * | 1     | (withdrawn 16 Nov 2026: there is no "may it write" layer any more - see MODULE_READ_ONLY) |
 * | 2     | May this user enter the Module?       | the Company's administrator| MODULE_ACCESS_NOT_GRANTED   | 403    |
 * | 3     | What may they do inside it?           | role                       | INSUFFICIENT_PERMISSIONS    | 403    |
 * | 4     | Which records may they see?           | the Module's own service   | RECORD_NOT_IN_SCOPE         | 404    |
 *
 * Layer 1 keeps `MODULE_DISABLED`, the code brief 8's switch already answered, so no caller changes.
 * Layer 3 reuses `INSUFFICIENT_PERMISSIONS`, the code `authorize()` (src/middlewares/auth.ts) already
 * answers for a role refusal, so a role refusal has one code wherever it is raised.
 * Layer 4 answers 404: "the record simply does not appear" (Plan p.27). It is raised by each Module's
 * own service (AS writes assoc's, SA writes sales'); platform supplies only this type and code.
 */

export type AccessLayer = 1 | 2 | 3 | 4;

export const ACCESS_REFUSAL = {
  MODULE_DISABLED: { layer: 1, status: 403, message: (moduleName: string) => `This needs the ${moduleName} module.` },
  /*
   * KEPT AS A CODE, UNREACHABLE BY DESIGN. "Read only" is withdrawn as a company-facing state (the
   * owner, PLATFORM.md section 4), so with two states - on and off - nothing can refuse a write
   * while allowing a read. The entry stays because an old client may still hold the code and a
   * reader of this table should find out what happened to it, rather than wonder.
   */
  MODULE_READ_ONLY: { layer: 1, status: 403, message: (moduleName: string) => `The ${moduleName} module is read-only for your company: its records can be viewed but not changed.` },
  MODULE_ACCESS_NOT_GRANTED: { layer: 2, status: 403, message: (moduleName: string) => `Ask your administrator for access to the ${moduleName} module.` },
  INSUFFICIENT_PERMISSIONS: { layer: 3, status: 403, message: () => "You do not have permission to do that." },
  RECORD_NOT_IN_SCOPE: { layer: 4, status: 404, message: () => "Not found." },
} as const satisfies Record<string, { layer: AccessLayer; status: number; message: (moduleName: string) => string }>;

export type AccessRefusalCode = keyof typeof ACCESS_REFUSAL;

/** A refusal at one of the four layers. Thrown by services, answered by `accessRefusalBody`. */
export class AccessRefused extends Error {
  readonly layer: AccessLayer;
  readonly statusCode: number;
  constructor(
    readonly code: AccessRefusalCode,
    readonly module: string | null,
    message?: string,
  ) {
    const def = ACCESS_REFUSAL[code];
    super(message ?? def.message(module ?? "requested"));
    this.name = "AccessRefused";
    this.layer = def.layer;
    this.statusCode = def.status;
  }
}

/**
 * Layer 4, for a Module's service: the record exists but is outside the caller's scope (another
 * Association, another Project). It answers exactly like a record that does not exist.
 */
export class RecordNotInScope extends AccessRefused {
  constructor(module: string | null) {
    super("RECORD_NOT_IN_SCOPE", module);
    this.name = "RecordNotInScope";
  }
}

/** Layer 4 as a guard: returns the record when in scope, throws RecordNotInScope otherwise. */
export function requireInScope<T>(record: T | null | undefined, inScope: (record: T) => boolean, module: string | null): T {
  if (record == null || !inScope(record)) throw new RecordNotInScope(module);
  return record;
}

/** The JSON body every refusal answers with: one shape for all four layers. */
export function accessRefusalBody(err: AccessRefused): { success: false; error: string; code: AccessRefusalCode; layer: AccessLayer; module?: string } {
  return { success: false, error: err.message, code: err.code, layer: err.layer, ...(err.module ? { module: err.module } : {}) };
}
