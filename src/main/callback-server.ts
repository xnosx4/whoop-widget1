import http from "http";
import { CallbackError } from "../shared/errors";
import { statesMatch } from "../shared/oauth";
import type { CallbackWait } from "./contracts";

export type { CallbackWait };

const SUCCESS_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Strap Stats</title>
  <style>
    body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #0b0d10; color: #f4f6f8; font-family: "Segoe UI", sans-serif; }
    main { max-width: 28rem; padding: 2rem; text-align: center; }
    h1 { font-size: 1.1rem; font-weight: 600; letter-spacing: 0.14em; }
    p { color: #9aa3ad; line-height: 1.5; }
  </style>
</head>
<body>
  <main>
    <h1>STRAP STATS</h1>
    <p>You're connected. You can close this tab and return to the widget.</p>
  </main>
</body>
</html>`;

const ERROR_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Strap Stats</title>
  <style>
    body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #0b0d10; color: #f4f6f8; font-family: "Segoe UI", sans-serif; }
    main { max-width: 28rem; padding: 2rem; text-align: center; }
    h1 { font-size: 1.1rem; font-weight: 600; letter-spacing: 0.14em; }
    p { color: #9aa3ad; line-height: 1.5; }
  </style>
</head>
<body>
  <main>
    <h1>STRAP STATS</h1>
    <p>Sign-in didn't finish. Close this tab and try Connect account again.</p>
  </main>
</body>
</html>`;

export function isLoopback(address: string | undefined): boolean {
  return address === "127.0.0.1" || address === "::1" || address === "::ffff:127.0.0.1";
}

function reply(res: http.ServerResponse, status: number, body: string, then?: () => void): void {
  const payload = Buffer.from(body, "utf8");
  res.writeHead(status, {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Content-Length": payload.length,
  });
  res.end(payload, () => then?.());
}

function bind(host: string, port: number, handler: http.RequestListener): Promise<http.Server> {
  return new Promise((resolve, reject) => {
    const server = http.createServer(handler);
    const onError = (error: Error) => reject(error);
    server.once("error", onError);
    server.listen(port, host, () => {
      server.removeListener("error", onError);
      resolve(server);
    });
  });
}

export async function listenForCallback(options: {
  port: number;
  expectedState: string;
  timeoutMs: number;
  bindIpv6?: boolean;
}): Promise<CallbackWait> {
  if (!/^[A-Za-z0-9]{8}$/.test(options.expectedState)) {
    throw new CallbackError("OAuth state must be 8 letters or digits.");
  }

  const gate: {
    resolve: (value: { code: string }) => void;
    reject: (error: Error) => void;
  } = {
    resolve: () => undefined,
    reject: () => undefined,
  };
  const result = new Promise<{ code: string }>((resolve, reject) => {
    gate.resolve = resolve;
    gate.reject = reject;
  });

  const servers: http.Server[] = [];
  let settled = false;
  let timer: NodeJS.Timeout | null = null;

  const closeServers = () => {
    for (const server of servers) server.close();
  };

  const fail = (error: Error) => {
    if (settled) return;
    settled = true;
    if (timer) clearTimeout(timer);
    gate.reject(error);
    closeServers();
  };

  const succeed = (code: string) => {
    if (settled) return;
    settled = true;
    if (timer) clearTimeout(timer);
    gate.resolve({ code });
    closeServers();
  };

  const handler: http.RequestListener = (req, res) => {
    if (!isLoopback(req.socket.remoteAddress)) {
      reply(res, 403, ERROR_HTML);
      return;
    }
    if ((req.url ?? "").length > 2048) {
      reply(res, 414, ERROR_HTML);
      return;
    }
    if (req.method !== "GET") {
      reply(res, 405, ERROR_HTML);
      return;
    }

    let url: URL;
    try {
      url = new URL(req.url ?? "/", "http://127.0.0.1");
    } catch {
      reply(res, 400, ERROR_HTML);
      return;
    }

    if (url.pathname !== "/callback") {
      reply(res, 404, ERROR_HTML);
      return;
    }
    if (settled) {
      reply(res, 409, ERROR_HTML);
      return;
    }

    const oauthError = url.searchParams.get("error");
    const state = url.searchParams.get("state");
    const code = url.searchParams.get("code");

    if (oauthError) {
      reply(res, 400, ERROR_HTML, () => fail(new CallbackError("WHOOP did not grant access. Try Connect account again.")));
      return;
    }
    if (!statesMatch(options.expectedState, state)) {
      reply(res, 400, ERROR_HTML, () =>
        fail(new CallbackError("Sign-in was rejected because the security check did not match. Try again.")),
      );
      return;
    }
    if (!code || code.length > 2048 || /[\s&]/.test(code)) {
      reply(res, 400, ERROR_HTML, () => fail(new CallbackError("WHOOP did not return a sign-in code. Try again.")));
      return;
    }
    reply(res, 200, SUCCESS_HTML, () => succeed(code));
  };

  let primary: http.Server;
  try {
    primary = await bind("127.0.0.1", options.port, handler);
  } catch (error) {
    const errno = error as NodeJS.ErrnoException;
    if (errno.code === "EADDRINUSE") {
      const shown = options.port === 0 ? 8765 : options.port;
      throw new CallbackError(
        `Port ${shown} is already in use. Close the other program using it, then try Connect account again.`,
      );
    }
    throw new CallbackError("Couldn't start the local sign-in page.");
  }
  servers.push(primary);

  const address = primary.address();
  const port = typeof address === "object" && address ? address.port : options.port;

  if (options.bindIpv6) {
    try {
      servers.push(await bind("::1", port, handler));
    } catch {
      // IPv4 loopback is enough when IPv6 isn't available.
    }
  }

  timer = setTimeout(() => {
    fail(new CallbackError("Sign-in timed out. Try Connect account again."));
  }, options.timeoutMs);

  return {
    port,
    result,
    cancel() {
      fail(new CallbackError("Sign-in was cancelled."));
    },
  };
}
