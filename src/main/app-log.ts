/**
 * A small log in the app data folder. It rotates once, to strap-stats.log.1,
 * so a stuck sleep score can be checked without filling the disk.
 */
import fs from "fs";
import path from "path";

const MAX_BYTES = 256 * 1024;

let filePath: string | null = null;

export function startAppLog(directory: string): void {
  fs.mkdirSync(directory, { recursive: true });
  filePath = path.join(directory, "strap-stats.log");
  appLog("started");
}

export function appLog(message: string): void {
  if (!filePath) return;
  const line = message.replace(/[\r\n]+/g, " ").slice(0, 500);
  try {
    rotate();
    fs.appendFileSync(filePath, `${new Date().toISOString()} ${line}\n`);
  } catch {
    /* Logging must not stop a refresh. */
  }
}

function rotate(): void {
  if (!filePath || !fs.existsSync(filePath)) return;
  if (fs.statSync(filePath).size < MAX_BYTES) return;
  const previous = `${filePath}.1`;
  fs.rmSync(previous, { force: true });
  fs.renameSync(filePath, previous);
}
