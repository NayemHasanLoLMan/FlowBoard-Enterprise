import { diffCalendarDays, parseLocalDate, relDate } from '../src/utils/dates.js';
import { isDoneColumnId } from '../src/utils/financials.js';
import { userCanAccessProject } from './auth.js';
import type { EmailMessage, EmailTransport } from './email.js';
import type { FlowBoardStore } from './store.js';

function todayInTimeZone(timeZone: string | undefined, fallback: string): string {
  const tz = (timeZone || 'UTC').trim() || 'UTC';
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    return fallback;
  }
}

/**
 * Evaluates time-based reminders across all projects with DB deduplication:
 * - Tasks due within 24 hours or overdue
 * - Active sprints ending within 24 hours
 * - Upcoming meetings scheduled for today
 */
export async function runReminderSweep(db: FlowBoardStore, emailTransport: EmailTransport, orgId?: string): Promise<number> {
  const targetOrgs = orgId ? [orgId] : await db.listOrganizationIds();
  let createdCount = 0;
  for (const currentOrgId of targetOrgs) {
    createdCount += await runReminderSweepForOrg(db, emailTransport, currentOrgId);
  }
  return createdCount;
}

async function runReminderSweepForOrg(db: FlowBoardStore, emailTransport: EmailTransport, orgId: string): Promise<number> {
  const today = relDate(0);
  const utcToday = new Date().toISOString().slice(0, 10);
  const users = await db.getUsers(orgId);
  const userMap = new Map(users.map((u) => [u.id, u]));
  const projects = await db.getProjects(orgId);
  const pendingEmails: EmailMessage[] = [];
  let createdCount = 0;

  for (const p of projects) {
    // 1. Task due tomorrow / overdue reminders
    for (const t of p.tasks) {
      if (!t.dueDate || !parseLocalDate(t.dueDate) || isDoneColumnId(p, t.columnId)) continue;
      const daysUntilDue = diffCalendarDays(today, t.dueDate);
      const assignee = userMap.get(t.assigneeId);
      if (
        !assignee ||
        assignee.status !== 'active' ||
        !userCanAccessProject(assignee, p.id, orgId) ||
        !assignee.notificationPrefs?.events?.dueSoon
      ) {
        continue;
      }

      if (daysUntilDue === 0 || daysUntilDue === 1) {
        const dedupeKey = `task-due:${t.id}:${today}`;
        if (await db.claimReminder(dedupeKey)) {
          const title = daysUntilDue === 0 ? `${t.key} is due today` : `${t.key} is due tomorrow`;
          const body = `"${t.title}" in ${p.name} is due ${t.dueDate}.`;
          await db.addNotification({
            userId: assignee.id,
            type: 'reminder',
            title,
            body,
            projectId: p.id,
            taskId: t.id,
            targetTab: 'board',
          }, orgId);
          createdCount++;
          if (assignee.notificationPrefs.email) {
            pendingEmails.push({ to: assignee.email, subject: `[FlowBoard] ${title}`, text: body });
          }
        }
      } else if (daysUntilDue < 0) {
        const dedupeKey = `task-overdue:${t.id}:${today}`;
        if (await db.claimReminder(dedupeKey)) {
          const title = `${t.key} is overdue (${Math.abs(daysUntilDue)}d)`;
          const body = `"${t.title}" in ${p.name} passed its due date (${t.dueDate}).`;
          await db.addNotification({
            userId: assignee.id,
            type: 'reminder',
            title,
            body,
            projectId: p.id,
            taskId: t.id,
            targetTab: 'board',
          }, orgId);
          createdCount++;
        }
      }
    }

    // 2. Active sprints ending today or tomorrow
    for (const sp of p.sprints) {
      if (sp.status !== 'active' || !parseLocalDate(sp.endDate)) continue;
      const daysLeft = diffCalendarDays(today, sp.endDate);
      if (daysLeft === 0 || daysLeft === 1) {
        const leads = users.filter(
          (u) =>
            u.status === 'active' &&
            (u.role === 'admin' || u.role === 'pm') &&
            userCanAccessProject(u, p.id, orgId) &&
            u.notificationPrefs?.events?.sprint
        );
        for (const lead of leads) {
          const dedupeKey = `sprint-end:${sp.id}:${lead.id}:${today}`;
          if (await db.claimReminder(dedupeKey)) {
            await db.addNotification({
              userId: lead.id,
              type: 'reminder',
              title: `${sp.name} ends ${daysLeft === 0 ? 'today' : 'tomorrow'}`,
              body: `Review incomplete tasks and sprint burndown in ${p.name}.`,
              projectId: p.id,
              targetTab: 'sprints',
              targetEntityId: sp.id,
            }, orgId);
            createdCount++;
          }
        }
      }
    }

    // 3. Upcoming meetings today (evaluated in the meeting's configured IANA timezone)
    for (const mt of p.meetings) {
      if (mt.status !== 'Upcoming' || !parseLocalDate(mt.date)) continue;
      const meetingToday = todayInTimeZone(mt.timezone, utcToday);
      if (mt.date !== meetingToday) continue;
      for (const uid of mt.attendees || []) {
        const member = userMap.get(uid);
        if (
          !member ||
          member.status !== 'active' ||
          !userCanAccessProject(member, p.id, orgId) ||
          !member.notificationPrefs?.events?.meeting
        ) {
          continue;
        }
        const dedupeKey = `meeting-today:${mt.id}:${uid}:${meetingToday}`;
        if (await db.claimReminder(dedupeKey)) {
          await db.addNotification({
            userId: uid,
            type: 'meeting',
            title: `Meeting today: ${mt.title}`,
            body: `Starts at ${mt.startTime || 'TBD'} (${mt.timezone || 'UTC'}) in ${p.name}.`,
            projectId: p.id,
            targetTab: 'meetings',
            targetEntityId: mt.id,
          }, orgId);
          createdCount++;
        }
      }
    }
  }

  for (let i = 0; i < pendingEmails.length; i += 5) {
    await Promise.allSettled(pendingEmails.slice(i, i + 5).map((msg) => emailTransport.send(msg)));
  }

  return createdCount;
}
