import { Menu, type MenuItemConstructorOptions } from "electron";

export function buildTrayMenu(input: {
  visible: boolean;
  alwaysOnTop: boolean;
  demoMode: boolean;
  onToggleVisible: () => void;
  onAlwaysOnTop: (value: boolean) => void;
  onRefresh: () => void;
  onDemoMode: (value: boolean) => void;
  onSettings: () => void;
  onQuit: () => void;
}): Menu {
  const template: MenuItemConstructorOptions[] = [
    { label: input.visible ? "Hide" : "Show", click: input.onToggleVisible },
    { type: "separator" },
    {
      label: "Always on Top",
      type: "checkbox",
      checked: input.alwaysOnTop,
      click: (item) => input.onAlwaysOnTop(item.checked),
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
