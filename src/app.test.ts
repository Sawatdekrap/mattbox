import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from './app';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

describe('createApp', () => {
  let server: Server;
  let url: string;

  beforeEach(async () => {
    await new Promise<void>(resolve => {
      server = createApp().listen(0, () => resolve());
    });
    url = `http://localhost:${(server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    await new Promise(resolve => server.close(resolve));
  });

  it('answers health checks', async () => {
    const response = await fetch(`${url}/health`);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('Health!');
  });
});
