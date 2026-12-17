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
  bpmPopoutEnabled: boolean;
  bpmPopoutPinned: boolean;
  strainPopoutEnabled: boolean;
  strainPopoutPinned: boolean;
  stepsPopoutEnabled: boolean;
  stepsPopoutPinned: boolean;
  onToggleVisible: () => void;
  onAlwaysOnTop: (value: boolean) => void;
  onOpacity: (percent: number) => void;
  onPresence: (key: "aboveFullscreen" | "showOnScreensaver" | "showOnLockScreen" | "everyDesktop", value: boolean) => void;
  onRefresh: () => void;
  onDemoMode: (value: boolean) => void;
  onOverlay: (value: boolean) => void;
  onOverlayClickThrough: (value: boolean) => void;
  onBpmPopout: (value: boolean) => void;
  onBpmPopoutPinned: (value: boolean) => void;
  onStrainPopout: (value: boolean) => void;
  onStrainPopoutPinned: (value: boolean) => void;
  onStepsPopout: (value: boolean) => void;
  onStepsPopoutPinned: (value: boolean) => void;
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
      label: "Show Mini widget",
      type: "checkbox",
      checked: input.overlayEnabled,
      click: (item) => input.onOverlay(item.checked),
    },
    {
      label: input.overlayClickThrough ? "Unpin Mini widget" : "Pin Mini widget",
      type: "checkbox",
      checked: input.overlayClickThrough,
      click: (item) => input.onOverlayClickThrough(item.checked),
    },
    {
      label: "Show BPM pop-out",
      type: "checkbox",
      checked: input.bpmPopoutEnabled,
      click: (item) => input.onBpmPopout(item.checked),
    },
    {
      label: input.bpmPopoutPinned ? "Unpin BPM pop-out" : "Pin BPM pop-out",
      type: "checkbox",
      checked: input.bpmPopoutPinned,
      click: (item) => input.onBpmPopoutPinned(item.checked),
    },
    {
      label: "Show Strain pop-out",
      type: "checkbox",
      checked: input.strainPopoutEnabled,
      click: (item) => input.onStrainPopout(item.checked),
    },
    {
      label: input.strainPopoutPinned ? "Unpin Strain pop-out" : "Pin Strain pop-out",
      type: "checkbox",
      checked: input.strainPopoutPinned,
      click: (item) => input.onStrainPopoutPinned(item.checked),
    },
    {
      label: "Show Steps pop-out",
      type: "checkbox",
      checked: input.stepsPopoutEnabled,
      click: (item) => input.onStepsPopout(item.checked),
    },
    {
      label: input.stepsPopoutPinned ? "Unpin Steps pop-out" : "Pin Steps pop-out",
      type: "checkbox",
      checked: input.stepsPopoutPinned,
      click: (item) => input.onStepsPopoutPinned(item.checked),
    },
    { type: "separator" },
    { label: "Settings", click: input.onSettings },
    { label: "Quit", click: input.onQuit },
  ];
  return Menu.buildFromTemplate(template);
}
