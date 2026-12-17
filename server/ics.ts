import type { Meeting, Project, User } from '../src/types/index.js';

function escapeIcsText(text: string): string {
  return (text || '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');
}

/** RFC 5545 §3.1: fold content lines at 75 UTF-8 octets using CRLF + single space. */
function foldIcsLine(line: string): string {
  if (Buffer.byteLength(line, 'utf8') <= 75) return line;
  const out: string[] = [];
  let cur = '';
  let curBytes = 0;
  let limit = 75;
  for (const ch of line) {
    const chBytes = Buffer.byteLength(ch, 'utf8');
    if (curBytes + chBytes > limit && cur.length > 0) {
      out.push(cur);
      cur = ` ${ch}`;
      curBytes = 1 + chBytes;
      limit = 75;
    } else {
      cur += ch;
      curBytes += chBytes;
    }
  }
  if (cur) out.push(cur);
  return out.join('\r\n');
}

function serializeIcs(lines: string[]): string {
  return `${lines.map(foldIcsLine).join('\r\n')}\r\n`;
}

function formatUtcStamp(dt: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${dt.getUTCFullYear()}${pad(dt.getUTCMonth() + 1)}${pad(dt.getUTCDate())}T${pad(dt.getUTCHours())}${pad(dt.getUTCMinutes())}${pad(dt.getUTCSeconds())}Z`;
}

function getTimeZoneOffsetMs(utcMs: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(utcMs));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value || 0);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return asUtc - utcMs;
}

/**
 * Converts a local wall-clock date/time in an IANA timezone (e.g. "Asia/Dhaka")
 * into an RFC 5545 UTC timestamp (`YYYYMMDDTHHMMSSZ`), with a 2-pass DST refinement.
 */
export function formatIcsDateTime(
  dateStr: string,
  timeStr = '09:00',
  addSeconds = 0,
  timeZone = 'UTC'
): string {
  const [yRaw, mRaw, dRaw] = (dateStr || '').split('-').map(Number);
  const [hhRaw, mmRaw] = (timeStr || '09:00').split(':').map(Number);
  const y = Number.isFinite(yRaw) ? yRaw : 2026;
  const m = Number.isFinite(mRaw) ? mRaw : 1;
  const d = Number.isFinite(dRaw) ? dRaw : 1;
  const hh = Number.isFinite(hhRaw) ? hhRaw : 9;
  const mm = Number.isFinite(mmRaw) ? mmRaw : 0;
  const wallUtcMs = Date.UTC(y, m - 1, d, hh, mm, 0);

  let resolvedUtcMs = wallUtcMs;
  const tz = (timeZone || 'UTC').trim();
  if (tz && tz.toUpperCase() !== 'UTC') {
    try {
      const off1 = getTimeZoneOffsetMs(wallUtcMs, tz);
      const pass1 = wallUtcMs - off1;
      const off2 = getTimeZoneOffsetMs(pass1, tz);
      const pass2 = wallUtcMs - off2;
      const off3 = getTimeZoneOffsetMs(pass2, tz);
      // On nonexistent spring-forward gap times, shift forward instead of backward
      resolvedUtcMs = off3 === off2 ? pass2 : off2 > off1 ? pass1 : pass2;
    } catch {
      resolvedUtcMs = wallUtcMs;
    }
  }

  return formatUtcStamp(new Date(resolvedUtcMs + addSeconds * 1000));
}

function formatIcsAllDay(dateStr: string): string {
  return dateStr.replace(/-/g, '');
}

export function buildMeetingIcs(meeting: Meeting, projectName: string): string {
  const tz = meeting.timezone || 'UTC';
  const dtStart = formatIcsDateTime(meeting.date, meeting.startTime || '14:00', 0, tz);
  const dtEnd = formatIcsDateTime(meeting.date, meeting.startTime || '14:00', meeting.durationSec || 1800, tz);
  const dtStamp = formatUtcStamp();
  const descParts = [
    `Project: ${projectName}`,
    meeting.agenda ? `Agenda: ${meeting.agenda}` : '',
    meeting.meetingUrl ? `Join link: ${meeting.meetingUrl}` : '',
  ].filter(Boolean);

  return serializeIcs([
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//FlowBoard Enterprise//Calendar//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${meeting.id}@flowboard.local`,
    `DTSTAMP:${dtStamp}`,
    `DTSTART:${dtStart}`,
    `DTEND:${dtEnd}`,
    `SUMMARY:${escapeIcsText(`${meeting.title} (${projectName})`)}`,
    `DESCRIPTION:${escapeIcsText(descParts.join('\n'))}`,
    ...(meeting.meetingUrl ? [`LOCATION:${escapeIcsText(meeting.meetingUrl)}`] : []),
    'END:VEVENT',
    'END:VCALENDAR',
  ]);
}

export function buildWorkspaceIcs(projects: Project[], users: User[]): string {
  const dtStamp = formatUtcStamp();
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//FlowBoard Enterprise//Workspace Calendar//EN',
    'CALSCALE:GREGORIAN',
    'X-WR-CALNAME:FlowBoard Enterprise',
  ];

  for (const p of projects) {
    for (const m of p.meetings) {
      const tz = m.timezone || 'UTC';
      lines.push(
        'BEGIN:VEVENT',
        `UID:${m.id}@flowboard.local`,
        `DTSTAMP:${dtStamp}`,
        `DTSTART:${formatIcsDateTime(m.date, m.startTime || '14:00', 0, tz)}`,
        `DTEND:${formatIcsDateTime(m.date, m.startTime || '14:00', m.durationSec || 1800, tz)}`,
        `SUMMARY:${escapeIcsText(`[Meeting] ${m.title} (${p.key})`)}`,
        `DESCRIPTION:${escapeIcsText(m.agenda || m.transcript || p.name)}`,
        ...(m.meetingUrl ? [`LOCATION:${escapeIcsText(m.meetingUrl)}`] : []),
        'END:VEVENT'
      );
    }
    for (const ms of p.milestones) {
      if (!ms.dueDate) continue;
      lines.push(
        'BEGIN:VEVENT',
        `UID:${ms.id}@flowboard.local`,
        `DTSTAMP:${dtStamp}`,
        `DTSTART;VALUE=DATE:${formatIcsAllDay(ms.dueDate)}`,
        `SUMMARY:${escapeIcsText(`[Milestone] ${ms.title} (${p.key})`)}`,
        'END:VEVENT'
      );
    }
    for (const t of p.tasks) {
      if (!t.dueDate) continue;
      lines.push(
        'BEGIN:VEVENT',
        `UID:${t.id}@flowboard.local`,
        `DTSTAMP:${dtStamp}`,
        `DTSTART;VALUE=DATE:${formatIcsAllDay(t.dueDate)}`,
        `SUMMARY:${escapeIcsText(`[Task ${t.key}] ${t.title}`)}`,
        'END:VEVENT'
      );
    }
  }

  for (const u of users) {
    for (const d of u.ptoDates || []) {
      lines.push(
        'BEGIN:VEVENT',
        `UID:pto-${u.id}-${d}@flowboard.local`,
        `DTSTAMP:${dtStamp}`,
        `DTSTART;VALUE=DATE:${formatIcsAllDay(d)}`,
        `SUMMARY:${escapeIcsText(`[PTO] ${u.name}`)}`,
        'END:VEVENT'
      );
    }
  }

  lines.push('END:VCALENDAR');
  return serializeIcs(lines);
}
