import fs from "fs";
import { normalizeSettings, type PersistedSettings } from "../shared/settings";
import { replaceFile } from "./replace-file";

export class SettingsStore {
  private current: PersistedSettings;

  constructor(private readonly filePath: string) {
    this.current = this.read();
  }

  load(): PersistedSettings {
    return this.current;
  }

  save(next: PersistedSettings): PersistedSettings {
    this.current = normalizeSettings(next);
    replaceFile(this.filePath, `${JSON.stringify(this.current, null, 2)}\n`);
    return this.current;
  }

  private read(): PersistedSettings {
    try {
      if (!fs.existsSync(this.filePath)) return normalizeSettings({});
      return normalizeSettings(JSON.parse(fs.readFileSync(this.filePath, "utf8")));
    } catch {
      return normalizeSettings({});
    }
  }
}
