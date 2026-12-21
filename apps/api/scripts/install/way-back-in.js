/*
 * THE WAYS BACK IN, typed on the server when a person cannot sign in (deploy/README.md, "The way back in").
 *
 *   node scripts/install/way-back-in.js --code-off <e-mail>   no code at sign-in for this person any more
 *   node scripts/install/way-back-in.js --close <e-mail>      closes this login; never the last platform administrator's
 *   node scripts/install/way-back-in.js --unlock <e-mail>     ends the lock after five wrong passwords, now
 *   node scripts/install/way-back-in.js --reset-app <e-mail>  a lost phone: takes the authenticator app off this login and
 *                                                           ends its sessions; an administrator sets a new one up at the
 *                                                           next sign-in. For the last platform administrator, whom no
 *                                                           other administrator can reset.
 *
 * The last platform administrator's password is lost? First dist/prisma/create-platform-admin.js --another, then --close.
 *
 * Each change is written together with its audit record, in one transaction: both or neither. The record names the
 * server as the one who made it, and says what was before and after. Run twice, it changes nothing the second time.
 */
const { Stop, openDatabase, connect, run } = require("./postgres");

const WAYS = {
  "--unlock": {
    done: (u) => !u.failedSignIns && !u.signInLockedUntil,
    data: { failedSignIns: 0, signInLockedUntil: null },
    before: (u) => ({ failedSignIns: u.failedSignIns, signInLockedUntil: u.signInLockedUntil }),
    description: (u) => `Unlocked sign-in for ${u.email}, from the server`,
    said: (u) => `${u.email} can sign in again.`,
    already: (u) => `${u.email} is not locked already.`,
  },
  "--reset-app": {
    done: (u) => !u.appEnabledAt && !u.appSecret && !u.appPendingSecret,
    data: { appSecret: null, appPendingSecret: null, appEnabledAt: null, appLastStep: null, appRecoveryCodes: [], sessionVersion: { increment: 1 } },
    recorded: { appOn: false, appSettingUp: false, sessionsEnded: true },
    before: (u) => ({ appOn: Boolean(u.appEnabledAt && u.appSecret), appSettingUp: Boolean(u.appPendingSecret) }),
    description: (u) => `Reset the authenticator app of ${u.email}, from the server`,
    said: (u) => `${u.email} has no authenticator app now, and every session of it has ended. An administrator sets up a new one at the next sign-in.`,
    already: (u) => `${u.email} has no authenticator app already.`,
  },
  "--code-off": {
    done: (u) => !u.twoFactorEnabled,
    data: { twoFactorEnabled: false },
    before: (u) => ({ twoFactorEnabled: u.twoFactorEnabled }),
    description: (u) => `Disabled 2FA for ${u.email}, from the server`,
    said: (u) => `No code is asked of ${u.email} at sign-in any more.`,
    already: (u) => `No code is asked of ${u.email} already.`,
  },
  "--close": {
    done: (u) => u.isDeleted && !u.isActive,
    data: { isDeleted: true, isActive: false },
    before: (u) => ({ isDeleted: u.isDeleted, isActive: u.isActive }),
    description: (u) => `Closed the login ${u.email}, from the server`,
    said: (u) => `The login ${u.email} is closed.`,
    already: (u) => `The login ${u.email} is closed already.`,
    /** Two of these at once, each closing the other's: the second waits for the first, then counts. */
    async refuse(tx, u) {
      if (u.role !== "GLOBAL_ADMIN") return;
      await tx.$executeRawUnsafe("SELECT pg_advisory_xact_lock(hashtext('sukaan:platform-admins'))");
      if (await tx.user.count({ where: { role: "GLOBAL_ADMIN", isDeleted: false, isActive: true, id: { not: u.id } } })) return;
      throw new Stop(`${u.email} is the last platform administrator, so it stays open. Make another first: dist/prisma/create-platform-admin.js --another`);
    },
  },
};

async function wayBackIn(db, option, email) {
  const way = WAYS[option];
  const user = await db.user.findFirst({
    where: { email: { equals: email.trim(), mode: "insensitive" } },
    select: {
      id: true, email: true, name: true, role: true, companyId: true, twoFactorEnabled: true, isDeleted: true, isActive: true, failedSignIns: true, signInLockedUntil: true,
      appEnabledAt: true, appSecret: true, appPendingSecret: true,
    },
  });
  if (!user) throw new Stop(`No login has the e-mail ${email}.`);
  if (way.done(user)) {
    console.log(way.already(user));
    return 0;
  }
  await db.$transaction(async (tx) => {
    await way.refuse?.(tx, user);
    await tx.user.update({ where: { id: user.id }, data: way.data });
    await tx.auditLog.create({
      data: {
        action: "UPDATE",
        entityType: "USER",
        entityId: user.id,
        oldData: way.before(user),
        newData: way.recorded ?? way.data,
        description: way.description(user),
        userName: "the server (deploy/run.sh)",
        userRole: "SERVER",
        companyId: user.companyId,
        metadata: { from: "server", command: `way-back-in.js ${option}` },
      },
    });
  });
  console.log(way.said(user));
  console.log("Written to the audit log.");
  return 0;
}

if (require.main === module) {
  run(async () => {
    const [, , option, email] = process.argv;
    if (!WAYS[option] || !email || process.argv.length > 4) throw new Stop("Use: way-back-in.js --code-off <e-mail>, --close <e-mail>, --unlock <e-mail>, or --reset-app <e-mail>");
    const db = connect(await openDatabase());
    try {
      return await wayBackIn(db, option, email);
    } finally {
      await db.$disconnect();
    }
  });
}

module.exports = { wayBackIn };
