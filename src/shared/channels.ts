/** IPC channel names shared by the main process and the preload bridge. */
export const CHANNELS = {
  getState: "state:get",
  refresh: "data:refresh",
  alwaysOnTop: "pref:always-on-top",
  opacity: "pref:opacity",
  presence: "pref:presence",
  demoMode: "pref:demo-mode",
  interval: "pref:interval",
  saveCredentials: "auth:save-credentials",
  connect: "auth:connect",
  disconnect: "auth:disconnect",
  hide: "window:hide",
  resize: "window:resize",
  maximize: "window:maximize",
  copyText: "clipboard:write",
  stateEvent: "state:updated",
  openSettingsEvent: "ui:open-settings",
} as const;
