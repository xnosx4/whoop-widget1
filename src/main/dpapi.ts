/**
 * Current-user DPAPI via Windows PowerShell.
 * The blob matches .NET ProtectedData.Protect / Unprotect with null entropy,
 * which is what the lock screen provider uses.
 */
import { spawn } from "child_process";

const SCRIPT = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security
$mode = [Console]::In.ReadLine()
$b64 = [Console]::In.ReadToEnd().Trim()
$bytes = [Convert]::FromBase64String($b64)
if ($mode -eq 'protect') {
  $out = [System.Security.Cryptography.ProtectedData]::Protect($bytes, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)
} else {
  $out = [System.Security.Cryptography.ProtectedData]::Unprotect($bytes, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)
}
[Console]::Out.Write([Convert]::ToBase64String($out))
`;

export interface Protector {
  protect(plain: Buffer): Promise<Buffer>;
  unprotect(blob: Buffer): Promise<Buffer>;
}

export function createWindowsProtector(): Protector {
  return {
    protect: (plain) => invoke("protect", plain),
    unprotect: (blob) => invoke("unprotect", blob),
  };
}

function invoke(mode: "protect" | "unprotect", bytes: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", SCRIPT], {
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
    });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout.on("data", (chunk: Buffer) => out.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => err.push(chunk));
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) {
        const detail = Buffer.concat(err).toString("utf8").trim();
        reject(new Error(detail || `DPAPI ${mode} failed (${code}).`));
        return;
      }
      try {
        resolve(Buffer.from(Buffer.concat(out).toString("utf8").trim(), "base64"));
      } catch (error) {
        reject(error);
      }
    });
    child.stdin.end(`${mode}\n${bytes.toString("base64")}\n`);
  });
}
