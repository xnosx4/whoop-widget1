/**
 * DPAPI share file the lock screen provider reads.
 * Token generation decides which side has the newest refresh token.
 * The file lock is held for a whole refresh so both processes cannot rotate it at once.
 */
import { AsyncLocalStorage } from "async_hooks";
import fs from "fs";
import path from "path";
import type { Protector } from "./dpapi";
import type { TokenRepository } from "./contracts";
import { replaceFile } from "./replace-file";
import {
  SHARE_FILE_NAME,
  SHARE_LOCK_NAME,
  SHARE_LOCK_STALE_MS,
  decodeShareBlob,
  emptyShare,
  encodeShareBlob,
  metadataEquals,
  parseShareJson,
  serializeShare,
  type WidgetShareDocument,
} from "../shared/widget-share";
import type { TokenSet } from "../shared/types";

const held = new AsyncLocalStorage<true>();

export interface WidgetShare {
  exclusive<T>(run: () => Promise<T>): Promise<T>;
  read(): Promise<WidgetShareDocument | null>;
  update(mutator: (current: WidgetShareDocument) => WidgetShareDocument | null): Promise<void>;
  publishMetadata(
    next: Pick<WidgetShareDocument, "clientId" | "clientSecret" | "authMode" | "workerUrl" | "demoMode" | "refreshIntervalMinutes" | "cache">,
  ): Promise<void>;
  watch(onChange: () => void): () => void;
}

export function createWidgetShare(options: {
  directory: string;
  protector: Protector;
  now?: () => number;
}): WidgetShare {
  const filePath = path.join(options.directory, SHARE_FILE_NAME);
  const lockPath = path.join(options.directory, SHARE_LOCK_NAME);
  const now = options.now ?? (() => Date.now());
  let tail: Promise<void> = Promise.resolve();

  async function exclusive<T>(run: () => Promise<T>): Promise<T> {
    if (held.getStore()) return run();
    const previous = tail;
    let release = () => {};
    tail = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      await acquireLock(lockPath);
      try {
        return await held.run(true, run);
      } finally {
        fs.rmSync(lockPath, { force: true });
      }
    } finally {
      release();
    }
  }

  async function readPlain(): Promise<WidgetShareDocument | null> {
    try {
      if (!fs.existsSync(filePath)) return null;
      const payload = decodeShareBlob(fs.readFileSync(filePath));
      if (!payload) return null;
      const json = (await options.protector.unprotect(payload)).toString("utf8");
      return parseShareJson(json);
    } catch {
      return null;
    }
  }

  async function writePlain(doc: WidgetShareDocument): Promise<void> {
    const protectedBytes = await options.protector.protect(Buffer.from(serializeShare(doc), "utf8"));
    replaceFile(filePath, encodeShareBlob(protectedBytes));
  }

  async function update(mutator: (current: WidgetShareDocument) => WidgetShareDocument | null): Promise<void> {
    await exclusive(async () => {
      const current = (await readPlain()) ?? emptyShare(new Date(now()).toISOString());
      const next = mutator(current);
      if (!next) return;
      await writePlain(next);
    });
  }

  return {
    exclusive,
    read() {
      return exclusive(() => readPlain());
    },
    update,
    async publishMetadata(next) {
      await update((current) => {
        if (metadataEquals(current, next)) return null;
        return { ...current, ...next, writtenAt: new Date(now()).toISOString() };
      });
    },
    watch(onChange) {
      fs.mkdirSync(options.directory, { recursive: true });
      let timer: NodeJS.Timeout | null = null;
      const watcher = fs.watch(options.directory, { persistent: false }, (_event, filename) => {
        if (filename && filename !== SHARE_FILE_NAME) return;
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => onChange(), 250);
      });
      return () => {
        if (timer) clearTimeout(timer);
        watcher.close();
      };
    },
  };
}

export function createSyncingTokenRepository(options: {
  inner: TokenRepository;
  share: WidgetShare;
  generationFile: string;
  now?: () => number;
}): TokenRepository {
  const now = options.now ?? (() => Date.now());

  function readGeneration(): number {
    try {
      if (!fs.existsSync(options.generationFile)) return 0;
      const parsed: unknown = JSON.parse(fs.readFileSync(options.generationFile, "utf8"));
      if (typeof parsed !== "object" || parsed == null || Array.isArray(parsed)) return 0;
      const value = (parsed as { tokenGeneration?: unknown }).tokenGeneration;
      return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : 0;
    } catch {
      return 0;
    }
  }

  function writeGeneration(generation: number): void {
    replaceFile(options.generationFile, `${JSON.stringify({ tokenGeneration: generation })}\n`);
  }

  function stamp(current: WidgetShareDocument, tokens: TokenSet | null, generation: number): WidgetShareDocument {
    return {
      ...current,
      tokens,
      tokenGeneration: generation,
      writtenAt: new Date(now()).toISOString(),
    };
  }

  return {
    load() {
      return options.share.exclusive(async () => {
        const local = await options.inner.load();
        const localGen = readGeneration();
        const snap = await options.share.read();
        const shareGen = snap?.tokenGeneration ?? 0;
        if (snap && shareGen > localGen) {
          if (snap.tokens) await options.inner.save(snap.tokens);
          else await options.inner.clear();
          writeGeneration(shareGen);
          return snap.tokens;
        }
        if (local && shareGen < localGen) {
          await options.share.update((current) => stamp(current, local, localGen));
          return local;
        }
        if (local && (!snap || !snap.tokens) && localGen === 0 && shareGen === 0) {
          writeGeneration(1);
          await options.share.update((current) => stamp(current, local, 1));
        }
        return local;
      });
    },
    async save(tokens) {
      await options.share.exclusive(async () => {
        const localGen = readGeneration();
        const snap = await options.share.read();
        const next = Math.max(localGen, snap?.tokenGeneration ?? 0) + 1;
        await options.inner.save(tokens);
        writeGeneration(next);
        await options.share.update((current) => stamp(current, tokens, next));
      });
    },
    async clear() {
      await options.share.exclusive(async () => {
        const localGen = readGeneration();
        const snap = await options.share.read();
        const next = Math.max(localGen, snap?.tokenGeneration ?? 0) + 1;
        await options.inner.clear();
        writeGeneration(next);
        await options.share.update((current) => stamp(current, null, next));
      });
    },
  };
}

async function acquireLock(lockPath: string): Promise<void> {
  const started = Date.now();
  for (;;) {
    try {
      const fd = fs.openSync(lockPath, "wx");
      try {
        fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, at: Date.now() }));
      } finally {
        fs.closeSync(fd);
      }
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== "EEXIST") throw error;
      if (lockIsStale(lockPath)) {
        fs.rmSync(lockPath, { force: true });
        continue;
      }
      if (Date.now() - started > SHARE_LOCK_STALE_MS + 5_000) {
        throw new Error("Timed out waiting for the WHOOP lock screen data file.");
      }
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
  }
}

function lockIsStale(lockPath: string): boolean {
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(lockPath, "utf8"));
    if (typeof parsed === "object" && parsed != null && !Array.isArray(parsed)) {
      const at = (parsed as { at?: unknown }).at;
      if (typeof at === "number") return Date.now() - at > SHARE_LOCK_STALE_MS;
    }
  } catch {
    // Fall through to the file timestamp when the lock contents are unreadable.
  }
  try {
    return Date.now() - fs.statSync(lockPath).mtimeMs > SHARE_LOCK_STALE_MS;
  } catch {
    return true;
  }
}
