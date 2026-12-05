/**
 * True when a request comes from the computer ChequeLeaf runs on.
 * The address is the connection's own, never a forwarded header, so another computer cannot claim to be this one.
 */
export function isLocalAddress(ip: string): boolean {
  if (ip === '::1') return true;
  const v4 = ip.startsWith('::ffff:') ? ip.slice('::ffff:'.length) : ip;
  return v4.startsWith('127.');
}
