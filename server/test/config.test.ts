import { expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';

it('listens on this machine only by default', () => {
  expect(loadConfig({})).toMatchObject({ port: 4300, host: '127.0.0.1', dataDir: './data' });
});

it('reads the port, host and data folder from the environment', () => {
  expect(loadConfig({ CHEQUELEAF_HOST: '0.0.0.0', CHEQUELEAF_PORT: '5000', CHEQUELEAF_DATA: 'x' }))
    .toMatchObject({ port: 5000, host: '0.0.0.0', dataDir: 'x' });
});
