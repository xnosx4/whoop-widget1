import { safeStorage } from "electron";
import fs from "fs";
import path from "path";
import { AuthError } from "../shared/errors";
import { isRecord } from "../shared/parse";
import type { TokenSet } from "../shared/types";
import type { SecretStore, TokenRepository } from "./contracts";
import { replaceFile } from "./replace-file";

function encrypt(plain: string): Buffer {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new AuthError("Secure storage isn't available, so the secret was not saved.");
  }
  return safeStorage.encryptString(plain);
}

function decrypt(data: Buffer): string {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new AuthError("Secure storage isn't available on this computer.");
  }
  return safeStorage.decryptString(data);
}

export function createSecureStores(directory: string): { secrets: SecretStore; tokens: TokenRepository } {
  const secretFile = path.join(directory, "client-secret.bin");
  const tokenFile = path.join(directory, "tokens.bin");

  const secrets: SecretStore = {
    async getClientSecret() {
      try {
        if (!fs.existsSync(secretFile)) return null;
        const plain = decrypt(fs.readFileSync(secretFile));
        return plain.trim() ? plain : null;
      } catch {
        return null;
      }
    },
    async setClientSecret(secret) {
      if (secret == null || secret.trim() === "") {
        fs.rmSync(secretFile, { force: true });
        return;
      }
      replaceFile(secretFile, encrypt(secret.trim()));
    },
  };

  const tokens: TokenRepository = {
    async load() {
      try {
        if (!fs.existsSync(tokenFile)) return null;
        return parseStoredTokens(decrypt(fs.readFileSync(tokenFile)));
      } catch {
        return null;
      }
    },
    async save(next) {
      replaceFile(tokenFile, encrypt(JSON.stringify(next)));
    },
    async clear() {
      fs.rmSync(tokenFile, { force: true });
    },
  };

  return { secrets, tokens };
}

function parseStoredTokens(raw: string): TokenSet | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(parsed)) return null;
  if (typeof parsed.accessToken !== "string" || typeof parsed.refreshToken !== "string") return null;
  if (typeof parsed.expiresAt !== "number" || !Number.isFinite(parsed.expiresAt)) return null;
  return {
    accessToken: parsed.accessToken,
    refreshToken: parsed.refreshToken,
    expiresAt: parsed.expiresAt,
    scope: typeof parsed.scope === "string" ? parsed.scope : "",
    tokenType: typeof parsed.tokenType === "string" ? parsed.tokenType : "bearer",
  };
}
