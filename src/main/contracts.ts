import type { HealthReport, Metrics, SleepDetail, TokenSet } from "../shared/types";

export interface CallbackWait {
  port: number;
  result: Promise<{ code: string }>;
  cancel: () => void;
}

export interface SecretStore {
  getClientSecret(): Promise<string | null>;
  setClientSecret(secret: string | null): Promise<void>;
}

export interface TokenRepository {
  load(): Promise<TokenSet | null>;
  save(tokens: TokenSet): Promise<void>;
  clear(): Promise<void>;
}

export interface AuthSession {
  hasTokens(): Promise<boolean>;
  exchangeAuthorizationCode(code: string): Promise<void>;
  disconnect(): Promise<void>;
}

export interface AccessSession {
  getAccessToken(): Promise<string>;
  forceRefresh(): Promise<void>;
}

export interface MetricsClient {
  loadMetrics(): Promise<Metrics>;
  loadHealth?(nowIso: string): Promise<HealthReport>;
  /** The night parsed from the same payloads as the latest loadMetrics call. */
  sleepDetail?(): SleepDetail;
}

export type ListenForCallback = (expectedState: string) => Promise<CallbackWait>;
