const FORMULA_PREFIX_RE = /^[\s]*[=+\-@\t\r]/;

/**
 * Neutralizes spreadsheet formula injection (DDE / CSV injection) and properly
 * escapes quotes, commas, and newlines per RFC 4180.
 */
export function sanitizeCSVCell(value: unknown): string {
  let str = value == null ? '' : String(value);
  if (FORMULA_PREFIX_RE.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function toCSV(rows: Record<string, unknown>[]): string {
  if (rows.length === 0) return '';
  const headerSet = new Set<string>();
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      headerSet.add(key);
    }
  }
  const headers = Array.from(headerSet);
  const lines = [headers.map(sanitizeCSVCell).join(',')];
  for (const row of rows) {
    lines.push(headers.map((h) => sanitizeCSVCell(row[h])).join(','));
  }
  return lines.join('\r\n');
}

export function downloadFile(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Defer revocation so browsers finish reading the object URL
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportAsJSON(data: unknown, filename: string): boolean {
  try {
    downloadFile(JSON.stringify(data, null, 2), filename, 'application/json;charset=utf-8;');
    return true;
  } catch {
    return false;
  }
}

export function exportAsCSV(rows: Record<string, unknown>[], filename: string): boolean {
  if (rows.length === 0) return false;
  // Prefix UTF-8 BOM for clean Excel Unicode import
  const csv = `\uFEFF${toCSV(rows)}`;
  downloadFile(csv, filename, 'text/csv;charset=utf-8;');
  return true;
}
