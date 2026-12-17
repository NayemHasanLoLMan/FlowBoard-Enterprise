import type { Project, Task, User } from '../types/index.js';

export type JqlOperator = '=' | '!=' | '~' | '>=' | '<=' | '>' | '<';

export interface JqlClause {
  field: string;
  operator: JqlOperator;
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

const PRIORITY_RANK: Record<string, number> = {
  low: 1,
  medium: 2,
  high: 3,
  urgent: 4,
};

function splitAndQuoteAware(input: string): string[] {
  const parts: string[] = [];
  let buf = '';
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quote) {
      buf += ch;
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      buf += ch;
      continue;
    }
    const rest = input.slice(i);
    const andMatch = /^\s+AND\s+/i.exec(rest);
    if (andMatch && buf.trim()) {
      parts.push(buf.trim());
      buf = '';
      i += andMatch[0].length - 1;
      continue;
    }
    buf += ch;
  }
  if (buf.trim()) parts.push(buf.trim());
  return parts;
}

/**
 * Lightweight Jira-style JQL parser.
 * Supports clauses like: `status = "In Progress" AND priority >= high AND assignee = marcus AND type = bug`
 * Falls back cleanly to plain text search when no `field op value` clauses are present.
 */
export function parseJql(raw: string): ParsedJql {
  const input = (raw || '').trim();
  if (!input) return { isQuery: false, clauses: [], freeText: '' };

  if (!/(?:!=|>=|<=|[=~<>])/.test(input)) {
    return { isQuery: false, clauses: [], freeText: input.toLowerCase() };
  }

  const parts = splitAndQuoteAware(input);
  const clauses: JqlClause[] = [];
  const freeTerms: string[] = [];

  const clauseRe = /^([a-zA-Z_]+)\s*(!=|>=|<=|=|~|>|<)\s*(?:"([^"]*)"|'([^']*)'|(\S+))$/;
  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const match = clauseRe.exec(trimmed);
    if (!match) {
      if (/(?:!=|>=|<=|[=~<>])/.test(trimmed)) {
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
    const operator = match[2] as JqlOperator;
    const value = (match[3] ?? match[4] ?? match[5] ?? '').trim().toLowerCase();
    if ((operator === '>' || operator === '<' || operator === '>=' || operator === '<=') && field !== 'points' && field !== 'priority') {
      return { isQuery: true, clauses: [], freeText: '', error: `Operator "${operator}" is only supported for points and priority` };
    }
    clauses.push({ field, operator, value });
  }

  return {
    isQuery: clauses.length > 0,
    clauses,
    freeText: freeTerms.join(' '),
  };
}

function matchSingle(actual: string, target: string, mode: 'exact' | 'substring'): boolean {
  const a = (actual || '').trim().toLowerCase();
  if (!target) return a === '';
  return mode === 'exact' ? a === target : a === target || a.includes(target);
}

function matchAny(values: string[], target: string, op: JqlOperator, equalsMode: 'exact' | 'substring'): boolean {
  const mode = op === '~' ? 'substring' : equalsMode;
  const matched = values.some((v) => matchSingle(v, target, mode));
  return op === '!=' ? !matched : matched;
}

function compareRank(actual: number, target: number, op: JqlOperator): boolean {
  if (!Number.isFinite(actual) || !Number.isFinite(target)) return false;
  switch (op) {
    case '=':
    case '~':
      return actual === target;
    case '!=':
      return actual !== target;
    case '>':
      return actual > target;
    case '>=':
      return actual >= target;
    case '<':
      return actual < target;
    case '<=':
      return actual <= target;
  }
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
        ok = matchAny([col?.name || '', col?.category || ''], c.value, c.operator, 'exact');
        break;
      case 'priority':
        if (c.operator === '>' || c.operator === '>=' || c.operator === '<' || c.operator === '<=') {
          ok = compareRank(PRIORITY_RANK[task.priority] ?? 0, PRIORITY_RANK[c.value] ?? NaN, c.operator);
        } else {
          ok = matchAny([task.priority], c.value, c.operator, 'exact');
        }
        break;
      case 'type':
      case 'issuetype':
        ok = matchAny([task.issueType], c.value, c.operator, 'exact');
        break;
      case 'assignee': {
        const target = c.value === 'unassigned' || c.value === 'empty' ? '' : c.value;
        if (target === '') {
          ok = c.operator === '!=' ? Boolean(task.assigneeId) : !task.assigneeId;
        } else {
          ok = matchAny([assignee?.name || '', assignee?.email || ''], target, c.operator, 'substring');
        }
        break;
      }
      case 'reporter':
        ok = matchAny([reporter?.name || '', reporter?.email || ''], c.value, c.operator, 'substring');
        break;
      case 'sprint':
        if (c.value === 'backlog' || c.value === 'empty' || c.value === '') {
          ok = c.operator === '!=' ? Boolean(task.sprintId) : !task.sprintId;
        } else if (c.value === 'active') {
          const isActive = sprint?.status === 'active';
          ok = c.operator === '!=' ? !isActive : isActive;
        } else {
          ok = matchAny([sprint?.name || ''], c.value, c.operator, 'substring');
        }
        break;
      case 'epic':
        ok = matchAny([epic?.name || ''], c.value, c.operator, 'substring');
        break;
      case 'version':
      case 'fixversion':
        ok = matchAny([release?.name || ''], c.value, c.operator, 'substring');
        break;
      case 'label':
      case 'tag':
        if (c.value === '' || c.value === 'empty') {
          const hasTags = (task.tags || []).length > 0;
          ok = c.operator === '!=' ? hasTags : !hasTags;
        } else {
          ok = matchAny(task.tags || [], c.value, c.operator, 'exact');
        }
        break;
      case 'key':
        ok = matchAny([task.key], c.value, c.operator, 'exact');
        break;
      case 'points':
        ok = c.value === '' ? false : compareRank(task.storyPoints, Number(c.value), c.operator);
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
