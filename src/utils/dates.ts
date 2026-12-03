const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Returns a local calendar date (YYYY-MM-DD) offset by `offsetDays` from today.
 * Avoids the UTC off-by-one shift caused by `toISOString()`.
 */
export function relDate(offsetDays: number, baseDate: Date = new Date()): string {
  const d = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate() + offsetDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Parses a strict YYYY-MM-DD date string into a local-midnight Date object.
 * Returns null for invalid strings or out-of-range calendar dates (e.g., 2026-02-31).
 */
export function parseLocalDate(dateStr?: string | null): Date | null {
  if (!dateStr) return null;
  const match = ISO_DATE_RE.exec(dateStr.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null;
  }
  return date;
}

/** Whole-day difference (b - a) in local calendar days. */
export function diffCalendarDays(aStr: string, bStr: string): number {
  const a = parseLocalDate(aStr);
  const b = parseLocalDate(bStr);
  if (!a || !b) return 0;
  const utcA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const utcB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((utcB - utcA) / 86_400_000);
}

export function formatDateShort(dateStr?: string, includeYear = false): string {
  if (!dateStr) return '—';
  const parsed = parseLocalDate(dateStr);
  if (!parsed) return '—';
  return parsed.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(includeYear ? { year: 'numeric' } : {}),
  });
}

export function formatRelativeTime(isoOrText?: string): string {
  if (!isoOrText) return '—';
  const time = Date.parse(isoOrText);
  if (Number.isNaN(time)) return isoOrText;
  const diffSec = Math.floor((Date.now() - time) / 1000);
  if (diffSec < 45) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 86400 * 7) return `${Math.floor(diffSec / 86400)}d ago`;
  return new Date(time).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export function formatCurrency(amount: number, currency = 'USD', showCents = false): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
      minimumFractionDigits: showCents ? 2 : 0,
      maximumFractionDigits: showCents ? 2 : 0,
    }).format(safe);
  } catch {
    return `$${safe.toFixed(showCents ? 2 : 0)}`;
  }
}

export function formatTimer(totalSeconds: number): string {
  const safe = Number.isFinite(totalSeconds) ? Math.max(0, Math.floor(totalSeconds)) : 0;
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  return [h, m, s].map((v) => String(v).padStart(2, '0')).join(':');
}

export function formatDurationMMSS(totalSeconds: number): string {
  const safe = Number.isFinite(totalSeconds) ? Math.max(0, Math.floor(totalSeconds)) : 0;
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function isOverdue(dueDate?: string, isDone = false): boolean {
  if (!dueDate || isDone) return false;
  const parsed = parseLocalDate(dueDate);
  if (!parsed) return false;
  return diffCalendarDays(dueDate, relDate(0)) > 0;
}

/** Returns start (Monday) and end (Sunday) YYYY-MM-DD for the current week + offsetWeeks. */
export function getWeekBounds(offsetWeeks = 0, baseDate: Date = new Date()): { start: string; end: string; label: string } {
  const day = baseDate.getDay(); // 0=Sun..6=Sat
  const diffToMon = (day === 0 ? -6 : 1 - day) + offsetWeeks * 7;
  const start = relDate(diffToMon, baseDate);
  const end = relDate(diffToMon + 6, baseDate);
  return {
    start,
    end,
    label: `${formatDateShort(start)} – ${formatDateShort(end)}`,
  };
}
