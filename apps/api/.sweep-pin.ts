// THE TIME-BOMB PROBE: pin only Date far in the future, run the suite, and read the failures.
// A test that passes on the real today and fails under this pin depends on the wall clock -
// the class that turned main red on 1 Dec 2026 (reservation holds, run 46619478351) after
// passing on 26 Nov on unchanged code. Timers stay real so mongod suites are untouched.
// Run: npx vitest run --config vitest.sweep.config.ts
// A file that pins its OWN clock must use setSystemTime after useFakeTimers, or this probe's
// earlier fake wins and the file reports a false positive (the `now` option of a second
// useFakeTimers call is ignored).
import { vi } from "vitest";
vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-06-15T12:00:00Z") });
