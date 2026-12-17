/**
 * Hosted WHOOP sign-in. This is the only file that holds the shared connection.
 *
 * CLIENT_ID is the public WHOOP client id. It is not a secret.
 * WORKER_URL is still a placeholder. After the Worker is deployed, replace it with the
 * origin only, such as https://strap-stats-oauth.example.workers.dev — no path, no secret.
 *
 * The client secret does not belong here. Set it as the Worker secret WHOOP_CLIENT_SECRET.
 * See worker/README.md. The WHOOP app already allows strapstats://oauth/callback.
 */
export const CLIENT_ID = "85253aa8-cddd-4010-ae62-ef4ea4640492";
/** Replace this after the Worker is deployed. */
export const WORKER_URL = "https://YOUR_WORKER.workers.dev";

export type AuthMode = "hosted" | "own";

export interface HostedEndpoint {
  clientId: string;
  workerUrl: string;
}

export function workerOrigin(value: string): string | null {
  const trimmed = value.trim();
  if (trimmed.length < 12 || trimmed.length > 300) return null;
  if (/your_/i.test(trimmed)) return null;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  if (url.username || url.password || url.search || url.hash) return null;
  if (url.pathname !== "/" && url.pathname !== "") return null;
  return url.origin;
}

export function isPublicClientId(value: string): boolean {
  const id = value.trim();
  if (id.length < 8 || id.length > 200) return false;
  if (/your_/i.test(id)) return false;
  return /^[A-Za-z0-9_-]+$/.test(id);
}

/** Null while WORKER_URL is still the placeholder. The public client id is already set. */
export function readHostedConfig(clientId = CLIENT_ID, workerUrl = WORKER_URL): HostedEndpoint | null {
  const id = clientId.trim();
  const origin = workerOrigin(workerUrl);
  if (!isPublicClientId(id) || !origin) return null;
  return { clientId: id, workerUrl: origin };
}

export function shareAuthFields(input: {
  authMode: AuthMode;
  ownClientId: string;
  ownClientSecret: string;
  hosted: HostedEndpoint | null;
}): { clientId: string; clientSecret: string; authMode: AuthMode; workerUrl: string } {
  if (input.authMode === "hosted") {
    return {
      authMode: "hosted",
      clientId: input.hosted?.clientId ?? "",
      clientSecret: "",
      workerUrl: input.hosted?.workerUrl ?? "",
    };
  }
  return {
    authMode: "own",
    clientId: input.ownClientId,
    clientSecret: input.ownClientSecret,
    workerUrl: "",
  };
}
