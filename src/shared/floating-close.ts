/**
 * Closing a floating window while the app is quitting is not the user hiding it.
 * The saved *Enabled flags must stay as the person left them.
 */
export function floatingCloseClearsEnabled(isQuitting: boolean): boolean {
  if (isQuitting) return false;
  return false;
}

export function floatingCloseShouldStayOpen(isQuitting: boolean): boolean {
  return !isQuitting;
}
