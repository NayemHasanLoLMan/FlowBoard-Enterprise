import type { Project, Task, User } from '../types';

export interface JqlClause {
  field: string;
  operator: '=' | '!=' | '~';
  value: string;
}

export interface ParsedJql {
  isQuery: boolean;
  clauses: JqlClause[];
  freeText: string;
  error?: string;
}

const KNOWN_FIELDS = new Set([
  'status',
  'priority',
  'assignee',
  'reporter',
  'type',
  'issuetype',
  'sprint',
  'epic',
  'version',
  'fixversion',
  'label',
  'tag',
  'key',
  'points',
]);

/**
 * Lightweight Jira-style JQL parser.
 * Supports clauses like: `status = "In Progress" AND priority != low AND assignee = marcus AND type = bug`
 * Falls back cleanly to plain text search when no `field op value` clauses are present.
 */
export function parseJql(raw: string): ParsedJql {
  const input = (raw || '').trim();
  if (!input) return { isQuery: false, clauses: [], freeText: '' };

  if (!/[=!~]/.test(input)) {
    return { isQuery: false, clauses: [], freeText: input.toLowerCase() };
  }

  const parts = input.split(/\s+AND\s+/i);
  const clauses: JqlClause[] = [];
  const freeTerms: string[] = [];

  const clauseRe = /^([a-zA-Z_]+)\s*(=|!=|~)\s*(?:"([^"]*)"|'([^']*)'|(\S+))$/;
  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const match = clauseRe.exec(trimmed);
    if (!match) {
      if (/[=!~]/.test(trimmed)) {
        return { isQuery: true, clauses: [], freeText: '', error: `Invalid query syntax near "${trimmed}"` };
      }
      freeTerms.push(trimmed.toLowerCase());
      continue;
    }
    const field = match[1].toLowerCase();
    if (!KNOWN_FIELDS.has(field)) {
      return {
        isQuery: true,
        clauses: [],
        freeText: '',
        error: `Unknown field "${match[1]}". Try: status, priority, assignee, type, sprint, epic, version, label`,
      };
    }
    const operator = match[2] as '=' | '!=' | '~';
    const value = (match[3] ?? match[4] ?? match[5] ?? '').trim().toLowerCase();
    clauses.push({ field, operator, value });
  }

  return {
    isQuery: clauses.length > 0,
    clauses,
    freeText: freeTerms.join(' '),
  };
}

function compareValues(actual: string, target: string, op: '=' | '!=' | '~'): boolean {
  const a = (actual || '').toLowerCase();
  if (op === '~') return a.includes(target);
  if (op === '!=') return a !== target && !a.includes(target);
  return a === target || a.includes(target);
}

export function matchesJql(
  task: Task,
  parsed: ParsedJql,
  project: Project,
  userMap: Map<string, User>
): boolean {
  if (parsed.error) return true;

  const col = project.columns.find((c) => c.id === task.columnId);
  const assignee = userMap.get(task.assigneeId);
  const reporter = task.reporterId ? userMap.get(task.reporterId) : undefined;
  const sprint = task.sprintId ? project.sprints.find((s) => s.id === task.sprintId) : undefined;
  const epic = task.epicId ? project.epics.find((e) => e.id === task.epicId) : undefined;
  const release = task.fixVersionId ? (project.releases || []).find((r) => r.id === task.fixVersionId) : undefined;

  for (const c of parsed.clauses) {
    let ok: boolean;
    switch (c.field) {
      case 'status':
        ok =
          compareValues(col?.name || '', c.value, c.operator) ||
          compareValues(col?.category || '', c.value, c.operator);
        break;
      case 'priority':
        ok = compareValues(task.priority, c.value, c.operator);
        break;
      case 'type':
      case 'issuetype':
        ok = compareValues(task.issueType, c.value, c.operator);
        break;
      case 'assignee': {
        const target = c.value === 'unassigned' || c.value === 'empty' ? '' : c.value;
        if (target === '') {
          ok = c.operator === '!=' ? Boolean(task.assigneeId) : !task.assigneeId;
        } else {
          ok =
            compareValues(assignee?.name || '', target, c.operator) ||
            compareValues(assignee?.email || '', target, c.operator);
        }
        break;
      }
      case 'reporter':
        ok = compareValues(reporter?.name || '', c.value, c.operator);
        break;
      case 'sprint':
        if (c.value === 'backlog' || c.value === 'empty') {
          ok = c.operator === '!=' ? Boolean(task.sprintId) : !task.sprintId;
        } else {
          ok = compareValues(sprint?.name || '', c.value, c.operator);
        }
        break;
      case 'epic':
        ok = compareValues(epic?.name || '', c.value, c.operator);
        break;
      case 'version':
      case 'fixversion':
        ok = compareValues(release?.name || '', c.value, c.operator);
        break;
      case 'label':
      case 'tag': {
        const joined = (task.tags || []).join(' ');
        ok = compareValues(joined, c.value, c.operator);
        break;
      }
      case 'key':
        ok = compareValues(task.key, c.value, c.operator);
        break;
      case 'points':
        ok = compareValues(String(task.storyPoints), c.value, c.operator);
        break;
      default:
        ok = true;
    }
    if (!ok) return false;
  }

  if (parsed.freeText) {
    const q = parsed.freeText;
    const hit =
      task.title.toLowerCase().includes(q) ||
      task.key.toLowerCase().includes(q) ||
      (task.description || '').toLowerCase().includes(q) ||
      (task.tags || []).some((t) => t.toLowerCase().includes(q));
    if (!hit) return false;
  }

  return true;
}
