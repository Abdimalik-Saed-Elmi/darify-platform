/*
 * THE WAYS BACK IN, typed on the server when a person cannot sign in (deploy/README.md, "The way back in").
 *
 *   node scripts/install/way-back-in.js --code-off <e-mail>   no code at sign-in for this person any more
 *   node scripts/install/way-back-in.js --close <e-mail>      closes this login, so a new platform administrator can be made
 *   node scripts/install/way-back-in.js --unlock <e-mail>     ends the lock after five wrong passwords, now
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
  },
};

run(async () => {
  const [, , option, email] = process.argv;
  const way = WAYS[option];
  if (!way || !email || process.argv.length > 4) throw new Stop("Use: way-back-in.js --code-off <e-mail>, --close <e-mail>, or --unlock <e-mail>");
  const db = connect(await openDatabase());
  try {
    const user = await db.user.findFirst({
      where: { email: { equals: email.trim(), mode: "insensitive" } },
      select: { id: true, email: true, name: true, role: true, companyId: true, twoFactorEnabled: true, isDeleted: true, isActive: true, failedSignIns: true, signInLockedUntil: true },
    });
    if (!user) throw new Stop(`No login has the e-mail ${email}.`);
    if (way.done(user)) {
      console.log(way.already(user));
      return 0;
    }
    await db.$transaction([
      db.user.update({ where: { id: user.id }, data: way.data }),
      db.auditLog.create({
        data: {
          action: "UPDATE",
          entityType: "USER",
          entityId: user.id,
          oldData: way.before(user),
          newData: way.data,
          description: way.description(user),
          userName: "the server (deploy/run.sh)",
          userRole: "SERVER",
          companyId: user.companyId,
          metadata: { from: "server", command: `way-back-in.js ${option}` },
        },
      }),
    ]);
    console.log(way.said(user));
    console.log("Written to the audit log.");
    return 0;
  } finally {
    await db.$disconnect();
  }
});
