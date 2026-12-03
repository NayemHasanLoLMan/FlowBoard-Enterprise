import fs from 'node:fs';
import path from 'node:path';
import type { Response } from 'express';

const SAFE_INLINE_MIME_PREFIXES = ['audio/', 'video/'];
const SAFE_INLINE_MIMES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'text/plain',
]);

/**
 * Strips CR/LF and unsafe header characters and produces an RFC 5987 Content-Disposition header.
 * Untrusted HTML/SVG/XML/JS files are ALWAYS forced to `attachment` to prevent stored XSS.
 */
export function buildSafeContentDisposition(filename: string, mimeType: string): string {
  const cleaned = filename.replace(/[\r\n]/g, '').replace(/[\\/]/g, '_').trim() || 'download';
  const asciiFallback = cleaned.replace(/[^\x20-\x7E]/g, '_').replace(/["\\;]/g, '_');
  const encoded = encodeURIComponent(cleaned).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

  const lowerMime = (mimeType || '').toLowerCase().split(';')[0].trim();
  const canInline =
    SAFE_INLINE_MIMES.has(lowerMime) ||
    SAFE_INLINE_MIME_PREFIXES.some((prefix) => lowerMime.startsWith(prefix));

  const dispositionType = canInline ? 'inline' : 'attachment';
  return `${dispositionType}; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}

export interface StorageProvider {
  exists(storedPath: string): boolean;
  remove(storedPath: string): void;
  streamToResponse(res: Response, storedPath: string, filename: string, mimeType: string): void;
}

export class LocalDiskStorage implements StorageProvider {
  public readonly baseDir: string;

  constructor(baseDir: string) {
    this.baseDir = path.resolve(baseDir);
    fs.mkdirSync(this.baseDir, { recursive: true });
  }

  exists(storedPath: string): boolean {
    const resolved = path.resolve(storedPath);
    if (!resolved.startsWith(this.baseDir)) return false;
    return fs.existsSync(resolved);
  }

  remove(storedPath: string): void {
    const resolved = path.resolve(storedPath);
    if (resolved.startsWith(this.baseDir) && fs.existsSync(resolved)) {
      fs.unlinkSync(resolved);
    }
  }

  streamToResponse(res: Response, storedPath: string, filename: string, mimeType: string): void {
    const resolved = path.resolve(storedPath);
    if (!resolved.startsWith(this.baseDir) || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'File not found in storage' });
      return;
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', buildSafeContentDisposition(filename, mimeType));
    res.type(mimeType || 'application/octet-stream');
    fs.createReadStream(resolved).pipe(res);
  }
}
