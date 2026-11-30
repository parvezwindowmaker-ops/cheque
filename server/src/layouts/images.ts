import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff]);

/** Decides the picture type from its first bytes. The uploaded name and declared type are not trusted. */
export function sniffImage(buf: Buffer): 'image/jpeg' | 'image/png' | null {
  if (buf.length >= PNG.length && buf.subarray(0, PNG.length).equals(PNG)) return 'image/png';
  if (buf.length >= JPEG.length && buf.subarray(0, JPEG.length).equals(JPEG)) return 'image/jpeg';
  return null;
}

const uploadsDir = (dataDir: string) => join(dataDir, 'uploads');

/** Saves a picture under a generated name and returns that name. */
export function saveImage(dataDir: string, buf: Buffer, type: 'image/jpeg' | 'image/png'): string {
  mkdirSync(uploadsDir(dataDir), { recursive: true });
  const name = `${randomBytes(16).toString('hex')}.${type === 'image/png' ? 'png' : 'jpg'}`;
  writeFileSync(join(uploadsDir(dataDir), name), buf);
  return name;
}

export function readImage(dataDir: string, name: string): { content: Buffer; type: string } | null {
  // Stored names are generated here; this check keeps a damaged database row from reaching other folders.
  if (!/^[0-9a-f]{32}\.(png|jpg)$/.test(name)) return null;
  try {
    return { content: readFileSync(join(uploadsDir(dataDir), name)), type: name.endsWith('.png') ? 'image/png' : 'image/jpeg' };
  } catch {
    return null;
  }
}

export function removeImage(dataDir: string, name: string | null): void {
  if (name && /^[0-9a-f]{32}\.(png|jpg)$/.test(name)) rmSync(join(uploadsDir(dataDir), name), { force: true });
}
