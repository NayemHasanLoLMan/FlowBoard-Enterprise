import React, { useId, useMemo, useState } from 'react';
import { Columns2, Edit3, FileText, History, Plus, RotateCcw, Save, Search, Trash2 } from 'lucide-react';
import type { Permissions, Project, ProjectDoc, User } from '../../types';
import { formatRelativeTime } from '../../utils/dates';

function renderInlineMarkdown(text: string): React.ReactNode {
  const tokenRe = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g;
  const parts = text.split(tokenRe);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return <strong key={idx} className="font-semibold text-slate-900 dark:text-white">{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return <em key={idx}>{part.slice(1, -1)}</em>;
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code key={idx} className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono text-xs text-indigo-600 dark:text-indigo-300">
          {part.slice(1, -1)}
        </code>
      );
    }
    const linkMatch = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part);
    if (linkMatch) {
      const [, label, rawUrl] = linkMatch;
      const safeUrl = /^(https?:|mailto:)/i.test(rawUrl.trim()) ? rawUrl.trim() : null;
      if (safeUrl) {
        return (
          <a key={idx} href={safeUrl} target="_blank" rel="noopener noreferrer" className="text-indigo-600 dark:text-indigo-400 underline">
            {label}
          </a>
        );
      }
      return <span key={idx}>{label}</span>;
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

const SafeMarkdown = React.memo(function SafeMarkdown({ content }: { content: string }) {
  const blocks = useMemo(() => {
    const lines = (content || '').split('\n');
    const elements: React.ReactNode[] = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];

      if (line.trim().startsWith('```')) {
        const codeLines: string[] = [];
        i++;
        while (i < lines.length && !lines[i].trim().startsWith('```')) {
          codeLines.push(lines[i]);
          i++;
        }
        elements.push(
          <pre key={`code-${i}`} className="p-3 rounded-xl bg-slate-900 text-slate-100 text-xs font-mono overflow-x-auto my-2">
            <code>{codeLines.join('\n')}</code>
          </pre>
        );
        i++;
        continue;
      }

      if (/^\d+\.\s+/.test(line.trim())) {
        const items: string[] = [];
        while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
          items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
          i++;
        }
        elements.push(
          <ol key={`ol-${i}`} className="list-decimal pl-5 space-y-1 text-sm text-slate-700 dark:text-slate-300">
            {items.map((item, idx) => <li key={idx}>{renderInlineMarkdown(item)}</li>)}
          </ol>
        );
        continue;
      }

      if (line.trim().startsWith('- ')) {
        const items: string[] = [];
        while (i < lines.length && lines[i].trim().startsWith('- ')) {
          items.push(lines[i].trim().slice(2));
          i++;
        }
        elements.push(
          <ul key={`ul-${i}`} className="list-disc pl-5 space-y-1 text-sm text-slate-700 dark:text-slate-300">
            {items.map((item, idx) => <li key={idx}>{renderInlineMarkdown(item)}</li>)}
          </ul>
        );
        continue;
      }

      if (line.startsWith('### ')) {
        elements.push(<h4 key={i} className="text-sm font-bold text-slate-900 dark:text-white pt-2">{renderInlineMarkdown(line.slice(4))}</h4>);
      } else if (line.startsWith('## ')) {
        elements.push(<h3 key={i} className="text-base font-bold text-slate-900 dark:text-white pt-3">{renderInlineMarkdown(line.slice(3))}</h3>);
      } else if (line.startsWith('# ')) {
        elements.push(<h2 key={i} className="text-xl font-bold text-slate-900 dark:text-white pt-2">{renderInlineMarkdown(line.slice(2))}</h2>);
      } else if (line.startsWith('> ')) {
        elements.push(
          <blockquote key={i} className="border-l-4 border-indigo-400 pl-3 italic text-sm text-slate-600 dark:text-slate-400">
            {renderInlineMarkdown(line.slice(2))}
          </blockquote>
        );
      } else if (line.trim() === '') {
        elements.push(<div key={i} className="h-1.5" />);
      } else {
        elements.push(
          <p key={i} className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            {renderInlineMarkdown(line)}
          </p>
        );
      }
      i++;
    }
    return elements;
  }, [content]);

  return <div className="space-y-2">{blocks}</div>;
});

interface ProjectDocsTabProps {
  project: Project;
  users: User[];
  perms: Permissions;
  onCreateDoc: (payload: { title: string; category: string; content: string }) => Promise<void>;
  onUpdateDoc: (docId: string, payload: { title: string; category: string; content: string }) => Promise<void>;
  onRestoreVersion: (docId: string, version: string) => Promise<void>;
  onDeleteDoc: (docId: string) => void;
}

export function ProjectDocsTab({
  project,
  users,
  perms,
  onCreateDoc,
  onUpdateDoc,
  onRestoreVersion,
  onDeleteDoc,
}: ProjectDocsTabProps) {
  const [selectedId, setSelectedId] = useState<string | null>(project.docs[0]?.id || null);
  const [editing, setEditing] = useState(false);
  const [creating, setCreating] = useState(false);
  const [splitPreview, setSplitPreview] = useState(true);
  const [showHistory, setShowHistory] = useState(false);
  const [search, setSearch] = useState('');
  const [draftTitle, setDraftTitle] = useState('');
  const [draftCat, setDraftCat] = useState('Architecture');
  const [draftContent, setDraftContent] = useState('');

  const titleId = useId();
  const catId = useId();
  const bodyId = useId();

  const userMap = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);

  const filteredDocs = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return project.docs;
    return project.docs.filter(
      (d) =>
        d.title.toLowerCase().includes(q) ||
        d.category.toLowerCase().includes(q) ||
        d.content.toLowerCase().includes(q)
    );
  }, [project.docs, search]);

  const activeDoc: ProjectDoc | undefined =
    project.docs.find((d) => d.id === selectedId) || project.docs[0];

  const startEdit = (doc: ProjectDoc) => {
    if (!perms.canEditDocs) return;
    setDraftTitle(doc.title);
    setDraftCat(doc.category);
    setDraftContent(doc.content);
    setCreating(false);
    setEditing(true);
    setShowHistory(false);
  };

  const startNew = () => {
    if (!perms.canEditDocs) return;
    setDraftTitle('');
    setDraftCat('Architecture');
    setDraftContent('# Document Title\n\n## Overview\n- Write key specifications here...\n');
    setCreating(true);
    setEditing(true);
    setShowHistory(false);
  };

  const handleSave = async () => {
    if (!perms.canEditDocs || !draftTitle.trim()) return;
    if (creating) {
      await onCreateDoc({ title: draftTitle.trim(), category: draftCat, content: draftContent });
    } else if (activeDoc) {
      await onUpdateDoc(activeDoc.id, { title: draftTitle.trim(), category: draftCat, content: draftContent });
    }
    setEditing(false);
    setCreating(false);
  };

  const author = activeDoc ? userMap.get(activeDoc.authorId) : undefined;

  return (
    <div className="p-4 lg:p-6 max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Sidebar List */}
      <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3 h-fit">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
            Knowledge Base ({project.docs.length})
          </h3>
          {perms.canEditDocs && (
            <button
              type="button"
              onClick={startNew}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" /> New Doc
            </button>
          )}
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
          <input
            aria-label="Search project docs"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search docs..."
            className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
          />
        </div>

        <div className="space-y-1.5">
          {filteredDocs.length === 0 ? (
            <div className="text-xs text-slate-400 py-6 text-center">No documents found.</div>
          ) : (
            filteredDocs.map((d) => (
              <button
                key={d.id}
                type="button"
                onClick={() => {
                  setSelectedId(d.id);
                  setEditing(false);
                  setCreating(false);
                  setShowHistory(false);
                }}
                className={`w-full text-left p-3 rounded-xl border transition-colors ${
                  activeDoc?.id === d.id && !creating
                    ? 'bg-indigo-50 dark:bg-indigo-500/15 border-indigo-300 dark:border-indigo-500/40'
                    : 'border-transparent hover:bg-slate-50 dark:hover:bg-slate-800/60'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold truncate">{d.title}</span>
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 shrink-0">
                    {d.version}
                  </span>
                </div>
                <div className="text-[11px] text-slate-400 mt-1">
                  {d.category} • {formatRelativeTime(d.updatedAt)}
                </div>
              </button>
            ))
          )}
        </div>
      </div>

      {/* Main Reader / Editor */}
      <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 min-h-[460px]">
        {editing && perms.canEditDocs ? (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <div className="flex-1 min-w-[200px]">
                <label htmlFor={titleId} className="sr-only">Document title</label>
                <input
                  id={titleId}
                  value={draftTitle}
                  onChange={(e) => setDraftTitle(e.target.value)}
                  placeholder="Document Title"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-bold"
                />
              </div>
              <div>
                <label htmlFor={catId} className="sr-only">Category</label>
                <select
                  id={catId}
                  value={draftCat}
                  onChange={(e) => setDraftCat(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                >
                  <option>Architecture</option>
                  <option>Operations</option>
                  <option>Design</option>
                  <option>AI Safety</option>
                  <option>Runbook</option>
                  <option>Meeting Notes</option>
                </select>
              </div>
              <button
                type="button"
                aria-pressed={splitPreview}
                onClick={() => setSplitPreview((s) => !s)}
                className={`inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-semibold border ${
                  splitPreview
                    ? 'bg-indigo-50 dark:bg-indigo-500/15 border-indigo-300 text-indigo-600 dark:text-indigo-300'
                    : 'border-slate-200 dark:border-slate-700 text-slate-600'
                }`}
              >
                <Columns2 className="w-3.5 h-3.5" aria-hidden="true" /> Preview
              </button>
            </div>

            <div className={`grid gap-4 ${splitPreview ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1'}`}>
              <div>
                <label htmlFor={bodyId} className="sr-only">Markdown content</label>
                <textarea
                  id={bodyId}
                  value={draftContent}
                  onChange={(e) => setDraftContent(e.target.value)}
                  rows={14}
                  className="w-full p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono leading-relaxed"
                />
              </div>
              {splitPreview && (
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 overflow-y-auto max-h-[340px]">
                  <div className="text-[10px] uppercase tracking-wider font-bold text-slate-400 mb-2">Live Preview</div>
                  <SafeMarkdown content={draftContent} />
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setEditing(false);
                  setCreating(false);
                }}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleSave()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"
              >
                <Save className="w-3.5 h-3.5" aria-hidden="true" /> Publish Version
              </button>
            </div>
          </div>
        ) : activeDoc ? (
          <div>
            <div className="flex flex-wrap items-start justify-between gap-3 pb-4 mb-5 border-b border-slate-200 dark:border-slate-800">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-400">
                    {activeDoc.category}
                  </span>
                  <span className="text-[11px] font-mono text-slate-400">{activeDoc.version}</span>
                </div>
                <h2 className="text-lg font-bold">{activeDoc.title}</h2>
                <div className="text-xs text-slate-400 mt-0.5">
                  Updated {formatRelativeTime(activeDoc.updatedAt)} by {author?.name || 'Team Member'}
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowHistory((h) => !h)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <History className="w-3.5 h-3.5" aria-hidden="true" />
                  History ({activeDoc.versions?.length || 0})
                </button>
                {perms.canEditDocs && (
                  <>
                    <button
                      type="button"
                      onClick={() => startEdit(activeDoc)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      <Edit3 className="w-3.5 h-3.5" aria-hidden="true" /> Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteDoc(activeDoc.id)}
                      aria-label={`Delete ${activeDoc.title}`}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </>
                )}
              </div>
            </div>

            {showHistory ? (
              <div className="space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Persisted Version Snapshots
                </h3>
                {(!activeDoc.versions || activeDoc.versions.length === 0) ? (
                  <div className="text-xs text-slate-400 py-6">No prior versions saved yet. Edit and publish to create a snapshot.</div>
                ) : (
                  activeDoc.versions.map((ver) => (
                    <div key={ver.version} className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 space-y-2">
                      <div className="flex items-center justify-between">
                        <div className="text-xs">
                          <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400">{ver.version}</span>{' '}
                          <span className="font-semibold">{ver.title}</span>
                          <span className="text-slate-400 ml-2">
                            {formatRelativeTime(ver.createdAt)} by {userMap.get(ver.authorId)?.name || 'Unknown'}
                          </span>
                        </div>
                        {perms.canEditDocs && (
                          <button
                            type="button"
                            onClick={() => {
                              void onRestoreVersion(activeDoc.id, ver.version);
                              setShowHistory(false);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-semibold"
                          >
                            <RotateCcw className="w-3 h-3" /> Restore
                          </button>
                        )}
                      </div>
                      <pre className="text-[11px] font-mono text-slate-500 whitespace-pre-wrap line-clamp-3">{ver.content}</pre>
                    </div>
                  ))
                )}
              </div>
            ) : (
              <SafeMarkdown content={activeDoc.content} />
            )}
          </div>
        ) : (
          <div className="h-full flex flex-col items-center justify-center text-slate-400 text-xs py-20">
            <FileText className="w-8 h-8 mb-2 opacity-40" aria-hidden="true" />
            Select or create a document to get started.
          </div>
        )}
      </div>
    </div>
  );
}
