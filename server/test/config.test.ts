import { expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';

it('listens on this machine only by default', () => {
  expect(loadConfig({})).toMatchObject({
    port: 4300, host: '127.0.0.1', dataDir: './data', clientIpHeader: null, https: false,
  });
});

it('reads the port, host and data folder from the environment', () => {
  expect(loadConfig({ CHEQUELEAF_HOST: '0.0.0.0', CHEQUELEAF_PORT: '5000', CHEQUELEAF_DATA: 'x' }))
    .toMatchObject({ port: 5000, host: '0.0.0.0', dataDir: 'x' });
});

it('reads the proxy header and HTTPS from the environment', () => {
  expect(loadConfig({ CHEQUELEAF_CLIENT_IP_HEADER: ' CF-Connecting-IP ', CHEQUELEAF_HTTPS: '1' }))
    .toMatchObject({ clientIpHeader: 'cf-connecting-ip', https: true });
  expect(loadConfig({ CHEQUELEAF_HTTPS: 'no' }).https).toBe(false);
});
