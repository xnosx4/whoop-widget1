/** Quiet strap scans must run inside a user gesture or Chromium throws SecurityError. */
export const QUIET_STRAP_SCAN = "window.__strapRequestDevice && window.__strapRequestDevice()";

export async function runQuietStrapScan(
  execute: (code: string, userGesture?: boolean) => Promise<unknown>,
  log: (message: string) => void,
): Promise<void> {
  log("ble gesture scan start");
  await execute(QUIET_STRAP_SCAN, true);
}
