import fs from "fs";
import path from "path";

/** Replace a file even when rename cannot overwrite an existing file (Windows). */
export function replaceFile(dest: string, data: string | Buffer): void {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const tmp = `${dest}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, data);
  try {
    if (fs.existsSync(dest)) fs.rmSync(dest);
    fs.renameSync(tmp, dest);
  } catch {
    fs.copyFileSync(tmp, dest);
    fs.rmSync(tmp, { force: true });
  }
}
