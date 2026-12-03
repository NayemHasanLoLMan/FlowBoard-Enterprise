import type { Meeting, Project, User } from '../src/types';

function escapeIcsText(text: string): string {
  return (text || '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

function formatIcsDateTime(dateStr: string, timeStr = '09:00', addSeconds = 0): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = (timeStr || '09:00').split(':').map(Number);
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1, hh || 9, mm || 0, addSeconds));
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${dt.getUTCFullYear()}${pad(dt.getUTCMonth() + 1)}${pad(dt.getUTCDate())}T${pad(dt.getUTCHours())}${pad(dt.getUTCMinutes())}${pad(dt.getUTCSeconds())}Z`;
}

function formatIcsAllDay(dateStr: string): string {
  return dateStr.replace(/-/g, '');
}

export function buildMeetingIcs(meeting: Meeting, projectName: string): string {
  const dtStart = formatIcsDateTime(meeting.date, meeting.startTime || '14:00', 0);
  const dtEnd = formatIcsDateTime(meeting.date, meeting.startTime || '14:00', meeting.durationSec || 1800);
  const dtStamp = formatIcsDateTime(new Date().toISOString().slice(0, 10), '00:00');
  const descParts = [
    `Project: ${projectName}`,
    meeting.agenda ? `Agenda: ${meeting.agenda}` : '',
    meeting.meetingUrl ? `Join link: ${meeting.meetingUrl}` : '',
  ].filter(Boolean);

  return [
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
    '',
  ].join('\r\n');
}

export function buildWorkspaceIcs(projects: Project[], users: User[]): string {
  const dtStamp = formatIcsDateTime(new Date().toISOString().slice(0, 10), '00:00');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//FlowBoard Enterprise//Workspace Calendar//EN',
    'CALSCALE:GREGORIAN',
    'X-WR-CALNAME:FlowBoard Enterprise',
  ];

  for (const p of projects) {
    for (const m of p.meetings) {
      lines.push(
        'BEGIN:VEVENT',
        `UID:${m.id}@flowboard.local`,
        `DTSTAMP:${dtStamp}`,
        `DTSTART:${formatIcsDateTime(m.date, m.startTime || '14:00', 0)}`,
        `DTEND:${formatIcsDateTime(m.date, m.startTime || '14:00', m.durationSec || 1800)}`,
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

  lines.push('END:VCALENDAR', '');
  return lines.join('\r\n');
}
