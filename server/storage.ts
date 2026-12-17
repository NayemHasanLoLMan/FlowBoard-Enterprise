import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import type { ReadableStream as NodeWebReadableStream } from 'node:stream/web';
import { del, get, put } from '@vercel/blob';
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

const ALLOWED_EXTENSIONS_BY_MIME: Record<string, Set<string>> = {
  'application/pdf': new Set(['.pdf']),
  'image/png': new Set(['.png']),
  'image/jpeg': new Set(['.jpg', '.jpeg']),
  'image/gif': new Set(['.gif']),
  'image/webp': new Set(['.webp']),
  'audio/wav': new Set(['.wav']),
  'audio/ogg': new Set(['.ogg', '.oga']),
  'audio/mpeg': new Set(['.mp3']),
  'audio/webm': new Set(['.weba', '.webm']),
  'video/webm': new Set(['.webm']),
  'audio/mp4': new Set(['.m4a', '.mp4']),
  'video/mp4': new Set(['.mp4', '.m4v']),
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': new Set(['.docx']),
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': new Set(['.xlsx']),
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': new Set(['.pptx']),
  'application/zip': new Set(['.zip']),
};

const TEXT_EXTENSIONS = new Set(['.txt', '.md', '.csv', '.json', '.log']);
const OFFICE_ZIP_EXTENSIONS: Record<string, string> = {
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.zip': 'application/zip',
};

export interface ValidatedUpload {
  ok: true;
  detectedMime: string;
}

export interface RejectedUpload {
  ok: false;
  error: string;
}

/**
 * Inspects actual file magic bytes from a Buffer (never trusting client-supplied MIME headers alone)
 * and blocks active content (HTML, SVG, XML, scripts, binaries).
 */
export function validateUploadedBuffer(
  rawBuf: Buffer,
  filename: string,
  mode: 'any' | 'media' = 'any'
): ValidatedUpload | RejectedUpload {
  const buf = rawBuf.subarray(0, 512);
  if (buf.length === 0) {
    return { ok: false, error: 'Empty files are not allowed' };
  }

  const rawName = (filename || '').trim();
  if (!rawName || /[.\s]+$/.test(filename || '')) {
    return { ok: false, error: 'Invalid filename: trailing dots or whitespace are not allowed' };
  }
  const ext = path.extname(rawName).toLowerCase();

  // Reject executable binaries (PE/MZ, ELF, Mach-O, shell shebang)
  if (
    (buf.length >= 2 && buf[0] === 0x4d && buf[1] === 0x5a) ||
    (buf.length >= 4 && buf[0] === 0x7f && buf[1] === 0x45 && buf[2] === 0x4c && buf[3] === 0x46) ||
    (buf.length >= 2 && buf[0] === 0x23 && buf[1] === 0x21)
  ) {
    return { ok: false, error: 'Executable and script files are not allowed' };
  }

  // Detect known binary signatures
  let detected: string | null = null;
  if (buf.length >= 5 && buf.subarray(0, 5).toString('ascii') === '%PDF-') {
    detected = 'application/pdf';
  } else if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    detected = 'image/png';
  } else if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    detected = 'image/jpeg';
  } else if (
    buf.length >= 6 &&
    (buf.subarray(0, 6).toString('ascii') === 'GIF87a' || buf.subarray(0, 6).toString('ascii') === 'GIF89a')
  ) {
    detected = 'image/gif';
  } else if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    detected = 'image/webp';
  } else if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WAVE'
  ) {
    detected = 'audio/wav';
  } else if (buf.length >= 4 && buf.subarray(0, 4).toString('ascii') === 'OggS') {
    detected = 'audio/ogg';
  } else if (buf.length >= 3 && buf.subarray(0, 3).toString('ascii') === 'ID3') {
    detected = 'audio/mpeg';
  } else if (buf.length >= 2 && buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0) {
    detected = 'audio/mpeg';
  } else if (buf.length >= 4 && buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) {
    detected = ext === '.weba' ? 'audio/webm' : 'video/webm';
  } else if (buf.length >= 12 && buf.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = buf.subarray(8, 12).toString('ascii').toLowerCase();
    detected = brand.startsWith('m4a') || ext === '.m4a' ? 'audio/mp4' : 'video/mp4';
  } else if (buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && (buf[2] === 0x03 || buf[2] === 0x05)) {
    detected = OFFICE_ZIP_EXTENSIONS[ext] || 'application/zip';
  }

  if (mode === 'media') {
    if (!detected || (!detected.startsWith('audio/') && !detected.startsWith('video/'))) {
      return {
        ok: false,
        error: 'Invalid media content. Only verified audio/video recordings (MP3, WAV, OGG, WebM, MP4) are accepted.',
      };
    }
    const allowedExts = ALLOWED_EXTENSIONS_BY_MIME[detected];
    if (!allowedExts || !allowedExts.has(ext)) {
      return { ok: false, error: `File extension "${ext || '(none)'}" does not match detected media type ${detected}` };
    }
    return { ok: true, detectedMime: detected };
  }

  if (detected) {
    const allowedExts = ALLOWED_EXTENSIONS_BY_MIME[detected];
    if (!allowedExts || !allowedExts.has(ext)) {
      return { ok: false, error: `File extension "${ext || '(none)'}" is not permitted for detected file type ${detected}` };
    }
    return { ok: true, detectedMime: detected };
  }

  // Plain UTF-8 text formats (scan up to 4 KB to block embedded HTML/SVG/XML/script payloads)
  const sample = rawBuf.subarray(0, 4096);
  const hasNull = sample.includes(0x00);
  if (!hasNull && TEXT_EXTENSIONS.has(ext)) {
    const headText = sample.toString('utf8').trimStart().toLowerCase();
    if (/^<(!doctype|html|svg|xml|script|iframe)\b/.test(headText) || /<(script|iframe)\b/.test(headText)) {
      return { ok: false, error: 'HTML, SVG, and script markup files are blocked for security' };
    }
    const textMime = ext === '.csv' ? 'text/csv' : ext === '.json' ? 'application/json' : 'text/plain';
    return { ok: true, detectedMime: textMime };
  }

  return {
    ok: false,
    error:
      'Unsupported or unverified file type. Allowed: PDF, PNG, JPG, GIF, WebP, DOCX, XLSX, PPTX, ZIP, MP3, WAV, OGG, MP4, WebM, TXT, MD, CSV, JSON.',
  };
}

export function validateUploadedFile(
  filePath: string,
  filename: string,
  mode: 'any' | 'media' = 'any'
): ValidatedUpload | RejectedUpload {
  let buf: Buffer;
  try {
    const fd = fs.openSync(filePath, 'r');
    try {
      const slice = Buffer.alloc(4096);
      const bytesRead = fs.readSync(fd, slice, 0, 4096, 0);
      buf = slice.subarray(0, bytesRead);
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return { ok: false, error: 'Unable to read uploaded file' };
  }
  return validateUploadedBuffer(buf, filename, mode);
}

/**
 * Strips CR/LF and unsafe header characters and produces an RFC 5987 Content-Disposition header.
 * Untrusted HTML/SVG/XML/JS files are ALWAYS forced to `attachment` to prevent stored XSS.
 */
export function buildSafeContentDisposition(filename: string, mimeType: string, forceDownload = false): string {
  const cleaned = filename.replace(/[\r\n]/g, '').replace(/[\\/]/g, '_').trim().slice(0, 180) || 'download';
  const asciiFallback = cleaned.replace(/[^\x20-\x7E]/g, '_').replace(/["\\;]/g, '_');
  const encoded = encodeURIComponent(cleaned).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

  const lowerMime = (mimeType || '').toLowerCase().split(';')[0].trim();
  const canInline =
    !forceDownload &&
    (SAFE_INLINE_MIMES.has(lowerMime) ||
      SAFE_INLINE_MIME_PREFIXES.some((prefix) => lowerMime.startsWith(prefix)));

  const dispositionType = canInline ? 'inline' : 'attachment';
  return `${dispositionType}; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}

export interface StorageProvider {
  readonly mode: 'disk' | 'blob';
  saveBuffer(safeKey: string, buffer: Buffer, mimeType: string): Promise<string>;
  remove(storedPath: string): Promise<void>;
  streamToResponse(
    res: Response,
    storedPath: string,
    filename: string,
    mimeType: string,
    forceDownload?: boolean
  ): Promise<void>;
}

export class LocalDiskStorage implements StorageProvider {
  public readonly mode = 'disk' as const;
  public readonly baseDir: string;

  constructor(baseDir: string) {
    this.baseDir = path.resolve(baseDir);
    fs.mkdirSync(this.baseDir, { recursive: true });
  }

  private isInsideBaseDir(storedPath: string): boolean {
    const resolved = path.resolve(storedPath);
    const rel = path.relative(this.baseDir, resolved);
    return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
  }

  exists(storedPath: string): boolean {
    if (!this.isInsideBaseDir(storedPath)) return false;
    return fs.existsSync(path.resolve(storedPath));
  }

  async saveBuffer(safeKey: string, buffer: Buffer): Promise<string> {
    const dest = path.resolve(this.baseDir, path.basename(safeKey));
    await fs.promises.writeFile(dest, buffer);
    return dest;
  }

  async remove(storedPath: string): Promise<void> {
    if (this.isInsideBaseDir(storedPath)) {
      const resolved = path.resolve(storedPath);
      if (fs.existsSync(resolved)) {
        await fs.promises.unlink(resolved);
      }
    }
  }

  async streamToResponse(
    res: Response,
    storedPath: string,
    filename: string,
    mimeType: string,
    forceDownload = false
  ): Promise<void> {
    const resolved = path.resolve(storedPath);
    if (!this.isInsideBaseDir(storedPath) || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'File not found in storage' });
      return;
    }
    res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'");
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', buildSafeContentDisposition(filename, mimeType, forceDownload));
    res.type(mimeType || 'application/octet-stream');
    fs.createReadStream(resolved).pipe(res);
  }
}

export class VercelBlobStorage implements StorageProvider {
  public readonly mode = 'blob' as const;

  async saveBuffer(safeKey: string, buffer: Buffer, mimeType: string): Promise<string> {
    const pathname = `uploads/${path.basename(safeKey)}`;
    const blob = await put(pathname, buffer, {
      access: 'private',
      contentType: mimeType || 'application/octet-stream',
      addRandomSuffix: false,
    });
    return blob.pathname;
  }

  async remove(storedPath: string): Promise<void> {
    if (!storedPath) return;
    try {
      await del(storedPath);
    } catch {
      // Ignore already-deleted blobs
    }
  }

  async streamToResponse(
    res: Response,
    storedPath: string,
    filename: string,
    mimeType: string,
    forceDownload = false
  ): Promise<void> {
    const result = await get(storedPath, { access: 'private' });
    if (!result || result.statusCode !== 200 || !result.stream) {
      res.status(404).json({ error: 'File not found in storage' });
      return;
    }
    res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'");
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', buildSafeContentDisposition(filename, mimeType, forceDownload));
    res.type(mimeType || result.blob.contentType || 'application/octet-stream');
    Readable.fromWeb(result.stream as unknown as NodeWebReadableStream).pipe(res);
  }
}
