import readline from "node:readline";
import { Writable } from "node:stream";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { UserRole } from "@prisma/client";
import prisma from "../lib/prisma";
import { usePostgres } from "../lib/db-provider";
import { createAuditLog } from "../lib/audit-log-writer";
import { newPasswordSchema } from "../lib/password-rules";

/*
 * THE FIRST PLATFORM ADMINISTRATOR of an empty database, from the person at the keyboard:
 *
 *   node dist/prisma/create-platform-admin.js
 *
 * It asks for the e-mail and, twice and without showing it, the password. Only without a keyboard does it read
 * PLATFORM_ADMIN_EMAIL, PLATFORM_ADMIN_PASSWORD and, if set, PLATFORM_ADMIN_NAME: a password typed into a command stays
 * in the shell's history. The password is stored hashed and is never printed. It refuses once a platform administrator exists: that one adds the others on the Users screen.
 *
 *   node dist/prisma/create-platform-admin.js --another
 *
 * makes one more although one exists, for when nobody can sign in as that one any more (deploy/README.md, "The way back in").
 */
const DEFAULT_NAME = "Platform Administrator";

const adminSchema = z.object({
  email: z.string().trim().email().toLowerCase(), // as sign-in looks it up
  name: z.string().min(2),
  password: newPasswordSchema,
});
export type AdminInput = { email: string; password: string; name?: string };

/** A refusal in plain words. Its message never holds what was typed. */
export class AdminRefused extends Error {}

export async function createPlatformAdmin(input: AdminInput, { another = false } = {}): Promise<{ id: string; email: string }> {
  const parsed = adminSchema.safeParse({ ...input, name: input.name?.trim() || DEFAULT_NAME });
  if (!parsed.success) {
    throw new AdminRefused(parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("\n"));
  }
  const { email, name, password } = parsed.data;
  const hashed = await bcrypt.hash(password, 10);
  return prisma.$transaction(async (tx) => {
    // Two people running this at once: the second waits here, then finds the first one's administrator.
    // The cast is because the MongoDB client's types, which the code is written against, have no SQL.
    if (usePostgres) {
      const sql = tx as unknown as { $executeRawUnsafe: (q: string) => Promise<number> };
      await sql.$executeRawUnsafe("SELECT pg_advisory_xact_lock(hashtext('sukaan:first-platform-admin'))");
    }
    const exists = await tx.user.findFirst({ where: { role: UserRole.GLOBAL_ADMIN, isDeleted: false }, select: { id: true } });
    if (exists && !another) {
      throw new AdminRefused("A platform administrator already exists. Sign in as that one to add others.");
    }
    if (await tx.user.findUnique({ where: { email }, select: { id: true } })) {
      throw new AdminRefused("That e-mail already belongs to another login.");
    }
    const user = await tx.user.create({
      data: { email, name, password: hashed, role: UserRole.GLOBAL_ADMIN, isActive: true, isDeleted: false },
      select: { id: true, email: true },
    });
    await createAuditLog(
      { action: "CREATE", entityType: "USER", entityId: user.id, description: `Created ${exists ? "another" : "the first"} platform administrator from the server`, metadata: { isGlobalAdmin: true } },
      tx,
    );
    return user;
  });
}

async function ask(): Promise<AdminInput> {
  const { PLATFORM_ADMIN_EMAIL: email, PLATFORM_ADMIN_PASSWORD: password, PLATFORM_ADMIN_NAME: name } = process.env;
  if (!process.stdin.isTTY) {
    if (email && password) return { email, password, name };
    throw new AdminRefused("There is no keyboard here: set PLATFORM_ADMIN_EMAIL and PLATFORM_ADMIN_PASSWORD.");
  }
  if (password) {
    throw new AdminRefused("Do not write the password in a command: the shell keeps it. Run this without PLATFORM_ADMIN_PASSWORD and type it when asked.");
  }
  let hidden = false;
  const output = new Writable({
    write(chunk, _encoding, done) {
      if (!hidden) process.stdout.write(chunk);
      done();
    },
  });
  const rl = readline.createInterface({ input: process.stdin, output, terminal: true });
  const question = (text: string, secret = false) =>
    new Promise<string>((resolve) => {
      hidden = false;
      rl.question(text, (answer) => {
        if (secret) process.stdout.write("\n");
        hidden = false;
        resolve(answer);
      });
      hidden = secret;
    });
  try {
    const typed = {
      email: await question("E-mail: "),
      name: await question(`Name (Enter for "${DEFAULT_NAME}"): `),
      password: await question("Password (not shown): ", true),
    };
    if ((await question("Password again: ", true)) !== typed.password) throw new AdminRefused("The two passwords differ.");
    return typed;
  } finally {
    rl.close();
  }
}

async function main() {
  const options = process.argv.slice(2);
  if (options.some((o) => o !== "--another") || options.length > 1) throw new AdminRefused("Use it alone, or with --another.");
  const user = await createPlatformAdmin(await ask(), { another: options.length === 1 });
  console.log(`Created the platform administrator ${user.email}.`);
}

if (require.main === module) {
  main()
    .catch((e) => {
      // A database error's message can repeat what was sent to it, so only its code is shown.
      const code = (e as { code?: string })?.code ?? (e as Error)?.name;
      console.error(e instanceof AdminRefused ? `REFUSED. Nothing was created.\n${e.message}` : `FAILED. Nothing was created (${code}).`);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
