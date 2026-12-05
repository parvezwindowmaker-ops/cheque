import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';

const config = loadConfig(process.env);
if (!config.webDir) {
  // After `npm run build` the web app sits next to the server.
  const built = resolve(import.meta.dirname, '../../web/dist/web/browser');
  if (existsSync(built)) config.webDir = built;
}
const app = await buildApp({ config });

try {
  await app.listen({ port: config.port, host: config.host });
  const shown = config.host === '0.0.0.0' ? 'localhost' : config.host;
  console.log(`ChequeLeaf is running at http://${shown}:${config.port}`);
  if (config.host !== '127.0.0.1' && config.host !== 'localhost') {
    console.log('Other machines on this network can reach it. Traffic is not encrypted.');
  }
  if (config.clientIpHeader) {
    console.log(`Behind a proxy: visitor addresses are read from the ${config.clientIpHeader} header.`);
  }
} catch (err) {
  console.error(err);
  process.exit(1);
}
