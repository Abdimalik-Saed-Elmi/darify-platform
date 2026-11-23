/**
 * A client that REFUSES WRITES, for proving "this read writes nothing" (test support only).
 *
 * Several services make that claim (a preview, a report, a statement). A before/after snapshot of the
 * collections is one proof of it and this is the other, and they fail differently, so a case should
 * use both:
 *   - the snapshot catches a write that leaves a trace, and misses a write that matches no row or is
 *     undone before the end (a write-then-delete);
 *   - this catches THE ATTEMPT, whatever it would have changed, and names the model and the method.
 *
 * WHAT IS FORBIDDEN IS THE CALLER'S TO SAY, in `forbid`. A name beginning with `$` is a method of the
 * client itself (`$transaction`, `$runCommandRaw`); any other name is a method of every model delegate
 * (`create`, `updateMany`). `WRITE_VERBS` is the usual set for a delegate. `$transaction` is NOT
 * forbidden by default: a pure read that must not open one (a preview) says so; a read that
 * legitimately runs inside a transaction does not.
 *
 * A guard nobody has seen fire proves nothing, so the case using this should also call one forbidden
 * method through the guarded client and assert `ReadOnlyViolation`.
 */

/** Every Prisma model method that writes. */
export const WRITE_VERBS = ["create", "createMany", "createManyAndReturn", "update", "updateMany", "updateManyAndReturn", "upsert", "delete", "deleteMany"] as const;

export class ReadOnlyViolation extends Error {
  constructor(
    public readonly target: string,
    public readonly method: string,
  ) {
    super(`A write was attempted through a read-only client: ${target}.${method}()`);
    this.name = "ReadOnlyViolation";
  }
}

export type ReadOnlyOptions = { forbid: readonly string[] };

export function readOnlyClient<T extends object>(db: T, options: ReadOnlyOptions): T {
  const onClient = new Set(options.forbid.filter((name) => name.startsWith("$")));
  const onDelegate = new Set(options.forbid.filter((name) => !name.startsWith("$")));
  const refuse = (target: string, method: string) => () => {
    throw new ReadOnlyViolation(target, method);
  };
  const guardDelegate = (model: string, delegate: object) =>
    new Proxy(delegate, {
      get(target, prop, receiver) {
        if (typeof prop === "string" && onDelegate.has(prop)) return refuse(model, prop);
        const value = Reflect.get(target, prop, receiver);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
  return new Proxy(db, {
    get(target, prop, receiver) {
      if (typeof prop === "string" && onClient.has(prop)) return refuse("client", prop);
      const value = Reflect.get(target, prop, receiver);
      if (typeof prop === "symbol" || prop.startsWith("$")) return typeof value === "function" ? value.bind(target) : value;
      if (value !== null && typeof value === "object") return guardDelegate(prop, value as object);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}
