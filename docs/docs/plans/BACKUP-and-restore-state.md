# Backups and a tested restore: what is actually there today

`PATH-TO-COMPLETE.md` section 10, deployment readiness, mine: *"**Backups, and a tested restore.** A
backup nobody has restored from is a belief, not a backup. Restore one into a scratch database and
tell me what was missing."* Checked 15 November 2026.

## The short answer: there is nothing to restore

**No backup is made by anything we build or run.** Checked:

- `scripts/` in the API worktree: 30-odd scripts, none of them a backup. `deploy.sh` contains no
  dump, no archive, no copy — searched for `backup` and `dump` and found neither line.
- `package.json`: no `backup`, `dump` or `restore` script.
- The demo's own tooling makes and resets a local database; it never copies one.

So the item cannot be done in the order it is written. **A restore cannot be rehearsed until
something makes a backup**, and today nothing does.

## What the repository does already know

The shape is written down — for a different purpose, but it is the same two commands.
`docs/plans/ANONYMISATION-procedure.md` steps C2 and E1 stream a production database into an
isolated replica set and archive it:

```
mongodump --uri "<read-only, readPreference=secondary>" --db <appdb> --archive --gzip
  | mongorestore --uri "mongodb://127.0.0.1:27017/?replicaSet=rs0" --archive --gzip --nsFrom … --nsTo …
```

That is the backup and the restore, already specified, already reviewed. What is missing is a
schedule, a destination **off the machine the database is on**, and one rehearsal.

## Why I could not rehearse it here, stated plainly

**The MongoDB Database Tools are not installed on this machine.** `C:\Program Files\MongoDB\Server\8.2\bin`
holds `mongod.exe` and `mongos.exe` only; there is no `mongodump` or `mongorestore`, and no
`MongoDB\Tools` directory. I did not install them: adding software to your machine is not mine to
decide, and a rehearsal against a *different* mechanism than the real one would prove nothing
anyway — which is exactly your point about belief.

I also did not invent a substitute (a driver-level collection copy). It would restore something,
and it would tell you nothing about the backup you will actually take.

## What this item needs, in order

1. **The tools**, on whatever machine will run the backup.
2. **A schedule**, and a destination that is not the same disk or the same host. A backup beside
   the database is a copy, not a backup.
3. **One rehearsal, written down**: restore the newest archive into a scratch database, start the
   API against it read-only, and check a named list — a company, its buildings and units, one
   lease, one invoice with its payment, the journal entries behind that payment, one owner ledger
   row, one uploaded document. Anything that does not come back is the answer to your question.
4. **The uploaded files are not in the database.** They go to a storage bucket (or, in the demo, to
   a folder). A database backup restores the row that names a photograph and not the photograph.
   Whatever backs up the files is a second mechanism and needs its own rehearsal.
5. **A restore has to be tried after every change to how the database is hosted**, not once.

## One thing I can say without the tools

Nothing in the system stores anything outside MongoDB and the file store: no second database, no
cache that holds the only copy of anything, no queue with state. So a database archive plus the
file store is, in principle, the whole system's data — which is the good news in this note.
