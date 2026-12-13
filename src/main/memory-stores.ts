import type { SecretStore, TokenRepository } from "./contracts";
import type { TokenSet } from "../shared/types";

export class MemorySecretStore implements SecretStore {
  private secret: string | null = null;

  async getClientSecret(): Promise<string | null> {
    return this.secret;
  }

  async setClientSecret(secret: string | null): Promise<void> {
    this.secret = secret;
  }
}

export class MemoryTokenRepository implements TokenRepository {
  private tokens: TokenSet | null = null;

  async load(): Promise<TokenSet | null> {
    return this.tokens ? { ...this.tokens } : null;
  }

  async save(tokens: TokenSet): Promise<void> {
    this.tokens = { ...tokens };
  }

  async clear(): Promise<void> {
    this.tokens = null;
  }
}
