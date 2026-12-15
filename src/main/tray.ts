import { Menu, type MenuItemConstructorOptions } from "electron";

export function buildTrayMenu(input: {
  visible: boolean;
  alwaysOnTop: boolean;
  opacity: number;
  aboveFullscreen: boolean;
  showOnScreensaver: boolean;
  showOnLockScreen: boolean;
  everyDesktop: boolean;
  demoMode: boolean;
  overlayEnabled: boolean;
  overlayClickThrough: boolean;
  onToggleVisible: () => void;
  onAlwaysOnTop: (value: boolean) => void;
  onOpacity: (percent: number) => void;
  onPresence: (key: "aboveFullscreen" | "showOnScreensaver" | "showOnLockScreen" | "everyDesktop", value: boolean) => void;
  onRefresh: () => void;
  onDemoMode: (value: boolean) => void;
  onOverlay: (value: boolean) => void;
  onOverlayClickThrough: (value: boolean) => void;
  onSettings: () => void;
  onQuit: () => void;
}): Menu {
  const showOn = (
    key: "aboveFullscreen" | "showOnScreensaver" | "showOnLockScreen" | "everyDesktop",
    label: string,
    checked: boolean,
  ): MenuItemConstructorOptions => ({
    label,
    type: "checkbox",
    checked,
    click: (item) => input.onPresence(key, item.checked),
  });
  const template: MenuItemConstructorOptions[] = [
    { label: "Show", click: input.onToggleVisible },
    { type: "separator" },
    {
      label: "Transparency",
      submenu: [100, 75, 50, 25].map((percent) => ({
        label: `${percent}% solid`,
        type: "radio" as const,
        checked: input.opacity === percent,
        click: () => input.onOpacity(percent),
      })),
    },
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
      ],
    },
    { label: "Refresh Now", click: input.onRefresh },
    {
      label: "Demo Mode",
      type: "checkbox",
      checked: input.demoMode,
      click: (item) => input.onDemoMode(item.checked),
    },
    {
      label: "Show mini widget (BPM, Recovery, Sleep)",
      type: "checkbox",
      checked: input.overlayEnabled,
      click: (item) => input.onOverlay(item.checked),
    },
    {
      label: input.overlayClickThrough ? "Unlock mini widget" : "Lock mini widget",
      type: "checkbox",
      checked: input.overlayClickThrough,
      click: (item) => input.onOverlayClickThrough(item.checked),
    },
    { type: "separator" },
    { label: "Settings", click: input.onSettings },
    { label: "Quit", click: input.onQuit },
  ];
  return Menu.buildFromTemplate(template);
}
