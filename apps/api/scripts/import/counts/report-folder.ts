/*
 * Data import: the folder a command writes its report to.
 */
import fs from "fs";
import path from "path";
import { CannotStart, errorName } from "./read-only";

/** The part of the path that exists, with every link followed. */
function existingPart(folder: string): string {
  let at = folder;
  while (!fs.existsSync(at) && path.dirname(at) !== at) at = path.dirname(at);
  return fs.realpathSync(at);
}

/**
 * The report files, open and empty, made before the work begins: a folder that cannot be used, or
 * that holds an earlier report, must stop the run at its start and not at its end.
 */
export function openReport(out: string, names: readonly string[]): number[] {
  for (let at = existingPart(out); ; at = path.dirname(at)) {
    // The code is public; the report is not.
    if (fs.existsSync(path.join(at, ".git")))
      throw new CannotStart("the report folder is inside a code repository; choose another --out");
    if (path.dirname(at) === at) break;
  }
  try {
    fs.mkdirSync(out, { recursive: true });
    if (fs.readdirSync(out).some((name) => /^(report|ids|refused|kept)\./.test(name)))
      throw new CannotStart("the report folder already holds a report; choose another --out");
    return names.map((name) => fs.openSync(path.join(out, name), "wx"));
  } catch (error) {
    if (error instanceof CannotStart) throw error;
    const { code } = error as NodeJS.ErrnoException;
    throw new CannotStart(`the report folder cannot be used (${code ?? errorName(error)})`);
  }
}
