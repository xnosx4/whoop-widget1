import { Menu, type MenuItemConstructorOptions } from "electron";

export function buildTrayMenu(input: {
  visible: boolean;
  alwaysOnTop: boolean;
  aboveFullscreen: boolean;
  showOnScreensaver: boolean;
  showOnLockScreen: boolean;
  everyDesktop: boolean;
  everyScreen: boolean;
  demoMode: boolean;
  onToggleVisible: () => void;
  onAlwaysOnTop: (value: boolean) => void;
  onPresence: (key: "aboveFullscreen" | "showOnScreensaver" | "showOnLockScreen" | "everyDesktop" | "everyScreen", value: boolean) => void;
  onRefresh: () => void;
  onDemoMode: (value: boolean) => void;
  onSettings: () => void;
  onQuit: () => void;
}): Menu {
  const showOn = (
    key: "aboveFullscreen" | "showOnScreensaver" | "showOnLockScreen" | "everyDesktop" | "everyScreen",
    label: string,
    checked: boolean,
  ): MenuItemConstructorOptions => ({
    label,
    type: "checkbox",
    checked,
    click: (item) => input.onPresence(key, item.checked),
  });
  const template: MenuItemConstructorOptions[] = [
    { label: input.visible ? "Hide" : "Show", click: input.onToggleVisible },
    { type: "separator" },
    {
      label: "Always on Top",
      type: "checkbox",
      checked: input.alwaysOnTop,
      click: (item) => input.onAlwaysOnTop(item.checked),
    },
    {
      label: "Show on",
      submenu: [
        showOn("aboveFullscreen", "Fullscreen apps", input.aboveFullscreen),
        showOn("showOnScreensaver", "Screensaver", input.showOnScreensaver),
        showOn("showOnLockScreen", "Lock screen", input.showOnLockScreen),
        showOn("everyDesktop", "Every desktop", input.everyDesktop),
        showOn("everyScreen", "Every screen", input.everyScreen),
      ],
    },
    { label: "Refresh Now", click: input.onRefresh },
    {
      label: "Demo Mode",
      type: "checkbox",
      checked: input.demoMode,
      click: (item) => input.onDemoMode(item.checked),
    },
    { type: "separator" },
    { label: "Settings", click: input.onSettings },
    { label: "Quit", click: input.onQuit },
  ];
  return Menu.buildFromTemplate(template);
}
