/**
 * Environment reading for the monorepo.
 *
 * One rule, and it is the project's rule in miniature: a reader that cannot answer says so and
 * throws. A silent default is how a gate ends up green against the wrong database.
 */

export class MissingConfigError extends Error {
  /** The variable that was missing. Not called `name`: that is Error's own property. */
  public readonly variable: string;

  constructor(variable: string) {
    super(
      `${variable} is not set. This is not defaulted on purpose: a config reader that guesses is how a gate ends up green against the wrong database.`,
    );
    this.name = "MissingConfigError";
    this.variable = variable;
  }
}

export type Env = Record<string, string | undefined>;

/** Required string. Throws when absent or blank. */
export function requireEnv(name: string, env: Env = process.env): string {
  const raw = env[name];
  if (raw === undefined || raw.trim() === "") throw new MissingConfigError(name);
  return raw;
}

/** Optional string, with an explicit fallback the caller can see at the call site. */
export function optionalEnv(name: string, fallback: string, env: Env = process.env): string {
  const raw = env[name];
  return raw === undefined || raw.trim() === "" ? fallback : raw;
}

/** Required integer. Throws when absent, blank, or not an integer. */
export function requireIntEnv(name: string, env: Env = process.env): number {
  const raw = requireEnv(name, env);
  if (!/^-?\d+$/.test(raw.trim())) {
    throw new Error(`${name} must be an integer, found ${JSON.stringify(raw)}`);
  }
  return Number.parseInt(raw, 10);
}

/** Required boolean, spelled out. Nothing is coerced: "1"/"0" and "yes"/"no" are rejected so a
 *  typo cannot read as false. */
export function requireBoolEnv(name: string, env: Env = process.env): boolean {
  const raw = requireEnv(name, env).trim().toLowerCase();
  if (raw === "true") return true;
  if (raw === "false") return false;
  throw new Error(`${name} must be exactly "true" or "false", found ${JSON.stringify(raw)}`);
}

export const NODE_ENVS = ["development", "test", "production"] as const;
export type NodeEnv = (typeof NODE_ENVS)[number];

export function nodeEnv(env: Env = process.env): NodeEnv {
  const raw = optionalEnv("NODE_ENV", "development", env);
  if ((NODE_ENVS as readonly string[]).includes(raw)) return raw as NodeEnv;
  throw new Error(`NODE_ENV must be one of ${NODE_ENVS.join(", ")}, found ${JSON.stringify(raw)}`);
}
