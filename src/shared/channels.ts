/** IPC channel names shared by the main process and the preload bridge. */
export const CHANNELS = {
  getState: "state:get",
  refresh: "data:refresh",
  alwaysOnTop: "pref:always-on-top",
  presence: "pref:presence",
  dismissScreensaver: "window:dismiss-screensaver",
  demoMode: "pref:demo-mode",
  interval: "pref:interval",
  saveCredentials: "auth:save-credentials",
  connect: "auth:connect",
  disconnect: "auth:disconnect",
  hide: "window:hide",
  copyText: "clipboard:write",
  stateEvent: "state:updated",
  openSettingsEvent: "ui:open-settings",
} as const;
