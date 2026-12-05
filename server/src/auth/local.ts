import type { FastifyRequest } from 'fastify';

/** True when an address belongs to the computer ChequeLeaf runs on. */
export function isLocalAddress(ip: string): boolean {
  if (ip === '::1') return true;
  const v4 = ip.startsWith('::ffff:') ? ip.slice('::ffff:'.length) : ip;
  return v4.startsWith('127.');
}

/**
 * The address of the visitor's computer.
 *
 * Without a proxy this is the connection's own address, never a header, so another computer cannot claim to be this
 * one. Behind a proxy such as a Cloudflare tunnel every connection comes from the proxy on this computer, so the
 * address is read from the header the proxy sets (CHEQUELEAF_CLIENT_IP_HEADER). Cloudflare writes that header itself
 * and overwrites any value a visitor sends. A request without it did not come through the proxy (for example through
 * an SSH tunnel), so it keeps its connection's address.
 */
export function clientIp(request: FastifyRequest): string {
  const header = request.server.config.clientIpHeader;
  if (header) {
    const value = request.headers[header];
    const first = (Array.isArray(value) ? value[0] : value)?.trim();
    if (first) return first;
  }
  return request.ip;
}
