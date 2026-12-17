import React, { useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import type { PriorityId, Project, TaskIssueType } from '../../types';
import { ModalShell } from '../common/ModalShell';

export interface ParsedCsvTask {
  title: string;
  description: string;
  issueType: TaskIssueType;
  priority: PriorityId;
  status?: string;
  storyPoints: number;
  dueDate?: string;
  tags: string[];
}

interface ImportCsvModalProps {
  project: Project;
  onClose: () => void;
  onImport: (tasks: ParsedCsvTask[]) => Promise<boolean | void>;
}

function parseCsvRows(raw: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (inQuotes) {
      if (ch === '"' && raw[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && raw[i + 1] === '\n') i++;
      row.push(cell.trim());
      if (row.some((v) => v.length > 0)) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some((v) => v.length > 0)) rows.push(row);
  return rows;
}

function normalizePriority(val: string): PriorityId {
  const v = val.toLowerCase();
  if (v.includes('urgent') || v.includes('highest') || v.includes('critical') || v.includes('blocker')) return 'urgent';
  if (v.includes('high')) return 'high';
  if (v.includes('low')) return 'low';
  return 'medium';
}

function normalizeIssueType(val: string): TaskIssueType {
  const v = val.toLowerCase();
  if (v.includes('bug') || v.includes('defect')) return 'bug';
  if (v.includes('story') || v.includes('feature')) return 'story';
  if (v.includes('epic')) return 'epic';
  return 'task';
}

function normalizeDate(val: string): string | undefined {
  const trimmed = val.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const parsed = Date.parse(trimmed);
  if (!Number.isNaN(parsed)) return new Date(parsed).toISOString().slice(0, 10);
  return undefined;
}

export function parseCsvToTasks(csvText: string): ParsedCsvTask[] {
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) return [];
  const headers = rows[0].map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ''));
  const colIdx = (aliases: string[]) => headers.findIndex((h) => aliases.includes(h));

  const titleIdx = colIdx(['summary', 'title', 'name', 'task', 'issuetitle']);
  if (titleIdx === -1) return [];
  const descIdx = colIdx(['description', 'details', 'notes', 'body']);
  const typeIdx = colIdx(['issuetype', 'type', 'kind']);
  const prioIdx = colIdx(['priority', 'severity']);
  const statusIdx = colIdx(['status', 'column', 'stage', 'state']);
  const ptsIdx = colIdx(['storypoints', 'points', 'estimate', 'sp']);
  const dueIdx = colIdx(['duedate', 'due', 'deadline']);
  const tagsIdx = colIdx(['labels', 'tags', 'components']);

  const tasks: ParsedCsvTask[] = [];
  for (const r of rows.slice(1)) {
    const title = (r[titleIdx] || '').trim();
    if (!title) continue;
    const ptsRaw = ptsIdx >= 0 ? Number.parseInt(r[ptsIdx] || '', 10) : 3;
    const rawTags = tagsIdx >= 0 ? (r[tagsIdx] || '').split(/[;|,]/).map((s) => s.trim()).filter(Boolean) : [];
    tasks.push({
      title: title.slice(0, 200),
      description: descIdx >= 0 ? (r[descIdx] || '').slice(0, 10_000) : '',
      issueType: typeIdx >= 0 ? normalizeIssueType(r[typeIdx] || '') : 'task',
      priority: prioIdx >= 0 ? normalizePriority(r[prioIdx] || '') : 'medium',
      status: statusIdx >= 0 && r[statusIdx] ? r[statusIdx] : undefined,
      storyPoints: Number.isFinite(ptsRaw) && ptsRaw >= 0 && ptsRaw <= 100 ? ptsRaw : 3,
      dueDate: dueIdx >= 0 && r[dueIdx] ? normalizeDate(r[dueIdx]) : undefined,
      tags: rawTags.slice(0, 8),
    });
    if (tasks.length >= 200) break;
  }
  return tasks;
}

export function parseTrelloJsonToTasks(rawJson: string): ParsedCsvTask[] {
  let doc: unknown;
  try {
    doc = JSON.parse(rawJson);
  } catch {
    return [];
  }
  if (!doc || typeof doc !== 'object') return [];
  const board = doc as {
    lists?: Array<{ id?: string; name?: string }>;
    cards?: Array<{
      name?: string;
      desc?: string;
      closed?: boolean;
      idList?: string;
      due?: string | null;
      labels?: Array<{ name?: string; color?: string }>;
    }>;
  };
  if (!Array.isArray(board.cards)) return [];
  const listNames = new Map<string, string>();
  for (const list of board.lists || []) {
    if (list.id && list.name) listNames.set(list.id, list.name);
  }

  const tasks: ParsedCsvTask[] = [];
  for (const card of board.cards) {
    const title = (card.name || '').trim();
    if (!title) continue;
    const labels = (card.labels || [])
      .map((l) => (l.name || l.color || '').trim())
      .filter(Boolean);
    const labelStr = labels.join(' ');
    const listName = card.idList ? listNames.get(card.idList) : undefined;
    tasks.push({
      title: title.slice(0, 200),
      description: (card.desc || '').slice(0, 10_000),
      issueType: normalizeIssueType(labelStr),
      priority: normalizePriority(labelStr),
      status: card.closed ? 'Done' : listName,
      storyPoints: 3,
      dueDate: card.due ? normalizeDate(card.due) : undefined,
      tags: ['Trello', ...labels].slice(0, 8),
    });
    if (tasks.length >= 200) break;
  }
  return tasks;
}

export function parseGitHubIssuesJsonToTasks(rawJson: string): ParsedCsvTask[] {
  let doc: unknown;
  try {
    doc = JSON.parse(rawJson);
  } catch {
    return [];
  }
  const items = Array.isArray(doc)
    ? doc
    : doc && typeof doc === 'object' && Array.isArray((doc as { items?: unknown[] }).items)
      ? (doc as { items: unknown[] }).items
      : [];

  const tasks: ParsedCsvTask[] = [];
  for (const raw of items) {
    if (!raw || typeof raw !== 'object') continue;
    const issue = raw as {
      number?: number;
      title?: string;
      body?: string | null;
      state?: string;
      html_url?: string;
      pull_request?: unknown;
      labels?: Array<string | { name?: string }>;
    };
    // GitHub's /issues endpoint also returns PRs; skip them cleanly
    if (issue.pull_request) continue;
    const title = (issue.title || '').trim();
    if (!title) continue;
    const labels = (issue.labels || [])
      .map((l) => (typeof l === 'string' ? l : l?.name || '').trim())
      .filter(Boolean);
    const labelStr = labels.join(' ');
    const refPrefix = issue.number ? `[GH-#${issue.number}] ` : '';
    const sourceFooter = issue.html_url ? `\n\nSource: ${issue.html_url}` : '';
    tasks.push({
      title: `${refPrefix}${title}`.slice(0, 200),
      description: `${(issue.body || '').trim()}${sourceFooter}`.trim().slice(0, 10_000),
      issueType: normalizeIssueType(labelStr),
      priority: normalizePriority(labelStr),
      status: issue.state?.toLowerCase() === 'closed' ? 'Done' : 'To Do',
      storyPoints: 3,
      tags: ['GitHub', ...labels].slice(0, 8),
    });
    if (tasks.length >= 200) break;
  }
  return tasks;
}

type ImportSource = 'csv' | 'trello' | 'github';

export function ImportCsvModal({ project, onClose, onImport }: ImportCsvModalProps) {
  const fileRef = useRef<HTMLInputElement>(null);

  const [source, setSource] = useState<ImportSource>('csv');
  const [rawText, setRawText] = useState('');
  const [importing, setImporting] = useState(false);

  const parsed =
    source === 'csv'
      ? parseCsvToTasks(rawText)
      : source === 'trello'
        ? parseTrelloJsonToTasks(rawText)
        : parseGitHubIssuesJsonToTasks(rawText);

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setRawText(text);
  };

  const handleSubmit = async () => {
    if (parsed.length === 0 || importing) return;
    setImporting(true);
    try {
      const ok = await onImport(parsed);
      if (ok !== false) onClose();
    } finally {
      setImporting(false);
    }
  };

  return (
    <ModalShell title={`Import Tasks into ${project.name}`} onClose={onClose} maxWidthClass="max-w-2xl">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Import source format">
          {(
            [
              ['csv', 'Jira / CSV'],
              ['trello', 'Trello JSON'],
              ['github', 'GitHub Issues JSON'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={source === id}
              onClick={() => {
                setSource(id);
                setRawText('');
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                source === id
                  ? 'bg-indigo-600 text-white border-indigo-600'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span>
            {source === 'csv' && (
              <>
                Supports Jira CSV exports (<code className="font-mono">Summary, Issue Type, Priority, Status, Story Points, Due Date, Labels</code>).
              </>
            )}
            {source === 'trello' && (
              <>
                Paste or upload a Trello Board JSON export (<code className="font-mono">Menu → Print and Export → Export as JSON</code>).
              </>
            )}
            {source === 'github' && (
              <>
                Paste or upload GitHub REST API <code className="font-mono">/repos/:owner/:repo/issues</code> JSON (PRs are skipped automatically).
              </>
            )}
          </span>
          <input
            ref={fileRef}
            type="file"
            accept={source === 'csv' ? '.csv,text/csv' : '.json,application/json'}
            onChange={handleFile}
            className="hidden"
          />
          <button type="button" onClick={() => fileRef.current?.click()} className="fb-btn-glass !h-8 !px-3 !text-xs">
            <Upload className="w-3.5 h-3.5" /> Choose {source === 'csv' ? '.csv' : '.json'} file
          </button>
        </div>

        <textarea
          value={rawText}
          onChange={(e) => setRawText(e.target.value)}
          rows={6}
          placeholder={
            source === 'csv'
              ? 'Summary,Issue Type,Priority,Status,Story Points,Due Date,Labels\nMigrate auth cookies,Story,High,In Progress,5,2026-12-30,Security;Auth'
              : source === 'trello'
                ? '{"lists":[{"id":"l1","name":"In Progress"}],"cards":[{"name":"Design portal","desc":"Client view","idList":"l1","labels":[{"name":"High"}]}]}'
                : '[{"number":42,"title":"Fix SSO redirect","body":"Details...","state":"open","labels":[{"name":"bug"},{"name":"high"}]}]'
          }
          className="w-full p-3 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-slate-950 text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
        />

        {parsed.length > 0 && (
          <div className="rounded-xl border border-slate-200/80 dark:border-white/10 overflow-hidden">
            <div className="px-3 py-2 bg-slate-50 dark:bg-white/[0.03] text-xs font-medium text-slate-600 dark:text-slate-300">
              Preview ({parsed.length} task{parsed.length === 1 ? '' : 's'} ready to import)
            </div>
            <div className="max-h-40 overflow-y-auto divide-y divide-slate-100 dark:divide-white/6 text-xs">
              {parsed.slice(0, 8).map((t, i) => (
                <div key={i} className="px-3 py-2 flex items-center justify-between gap-2">
                  <span className="font-medium text-slate-800 dark:text-slate-100 truncate">{t.title}</span>
                  <span className="font-mono text-xs text-slate-400 shrink-0">
                    {t.issueType} • {t.priority} • {t.storyPoints}pt
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="pt-2 border-t border-slate-200/80 dark:border-white/10 flex items-center justify-end gap-2">
          <button type="button" onClick={onClose} className="fb-btn-glass !h-9 !px-4 !text-xs">
            Cancel
          </button>
          <button
            type="button"
            disabled={parsed.length === 0 || importing}
            onClick={() => void handleSubmit()}
            className="fb-btn-primary !h-9 !px-4 !text-xs disabled:opacity-40"
          >
            {importing ? 'Importing...' : `Import ${parsed.length || ''} Task${parsed.length === 1 ? '' : 's'}`}
          </button>
        </div>
      </div>
    </ModalShell>
  );
}
