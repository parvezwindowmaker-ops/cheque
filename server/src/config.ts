export interface Config {
  port: number;
  /** 127.0.0.1 keeps the app on this machine. 0.0.0.0 opens it to the office network. */
  host: string;
  dataDir: string;
  /** Folder holding the built web app, or null to serve the API only. */
  webDir: string | null;
}

export function loadConfig(env: Record<string, string | undefined>): Config {
  const port = Number(env.CHEQUELEAF_PORT);
  return {
    port: Number.isInteger(port) && port > 0 && port < 65536 ? port : 4300,
    host: env.CHEQUELEAF_HOST?.trim() || '127.0.0.1',
    dataDir: env.CHEQUELEAF_DATA?.trim() || './data',
    webDir: env.CHEQUELEAF_WEB?.trim() || null,
  };
}
