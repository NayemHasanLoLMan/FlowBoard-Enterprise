import { useState } from 'react';
import { Edit3, Plus, Trash2 } from 'lucide-react';
import type { Permissions, Project, ProjectDoc, User } from '../../types';

interface ProjectDocsTabProps {
  project: Project;
  users: User[];
  currentUser: User;
  perms: Permissions;
  onSaveDoc: (doc: ProjectDoc) => void;
  onDeleteDoc: (docId: string) => void;
}

function renderInlineMarkdown(text: string): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return <strong key={i}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code key={i} className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono text-xs">
          {part.slice(1, -1)}
        </code>
      );
    }
    return <span key={i}>{part}</span>;
  });
}

function SimpleMarkdown({ content }: { content: string }) {
  return (
    <div className="space-y-2.5 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
      {content.split('\n').map((line, idx) => {
        if (line.startsWith('# ')) {
          return (
            <h3 key={idx} className="text-lg font-bold text-slate-900 dark:text-white pt-1">
              {line.slice(2)}
            </h3>
          );
        }
        if (line.startsWith('## ')) {
          return (
            <h4 key={idx} className="text-base font-bold text-slate-900 dark:text-white pt-2">
              {line.slice(3)}
            </h4>
          );
        }
        if (line.startsWith('- ')) {
          return (
            <div key={idx} className="flex gap-2 pl-2">
              <span className="text-indigo-500">•</span>
              <span>{renderInlineMarkdown(line.slice(2))}</span>
            </div>
          );
        }
        if (!line.trim()) return <div key={idx} className="h-1" />;
        return <p key={idx}>{renderInlineMarkdown(line)}</p>;
      })}
    </div>
  );
}

export function ProjectDocsTab({
  project,
  users,
  currentUser,
  perms,
  onSaveDoc,
  onDeleteDoc,
}: ProjectDocsTabProps) {
  const [selectedId, setSelectedId] = useState<string | null>(project.docs[0]?.id || null);
  const [editing, setEditing] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftCategory, setDraftCategory] = useState('Architecture');
  const [draftContent, setDraftContent] = useState('');

  const activeDoc = project.docs.find((d) => d.id === selectedId) || project.docs[0];

  const startNewDoc = () => {
    setSelectedId(null);
    setDraftTitle('Untitled Specification');
    setDraftCategory('Architecture');
    setDraftContent('# Overview\n\nWrite your documentation here...');
    setEditing(true);
  };

  const startEditDoc = (doc: ProjectDoc) => {
    setDraftTitle(doc.title);
    setDraftCategory(doc.category);
    setDraftContent(doc.content);
    setEditing(true);
  };

  const handleSave = () => {
    if (!draftTitle.trim()) return;
    const isExisting = Boolean(activeDoc && selectedId);
    const id = isExisting && activeDoc ? activeDoc.id : `d-${Date.now()}`;
    const version =
      isExisting && activeDoc
        ? `v${(parseFloat(activeDoc.version.replace('v', '')) + 0.1).toFixed(1)}`
        : 'v1.0';
    onSaveDoc({
      id,
      title: draftTitle.trim(),
      category: draftCategory,
      version,
      authorId: currentUser.id,
      updatedAt: 'Just now',
      content: draftContent,
    });
    setSelectedId(id);
    setEditing(false);
  };

  return (
    <div className="p-4 lg:p-6 max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-4 gap-6">
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-4 space-y-3 h-fit">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">Knowledge Base</h3>
          {perms.canEditDocs && (
            <button
              onClick={startNewDoc}
              aria-label="New document"
              className="p-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-100"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        <div className="space-y-1">
          {project.docs.map((d) => (
            <button
              key={d.id}
              onClick={() => {
                setSelectedId(d.id);
                setEditing(false);
              }}
              className={`w-full text-left p-2.5 rounded-xl text-xs transition-colors ${
                activeDoc?.id === d.id && !editing
                  ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300 font-semibold'
                  : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
              }`}
            >
              <p className="truncate">{d.title}</p>
              <p className="text-[10px] text-slate-400 mt-0.5">
                {d.category} • {d.version}
              </p>
            </button>
          ))}
        </div>
      </div>

      <div className="lg:col-span-3 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-6">
        {editing ? (
          <div className="space-y-4">
            <div className="flex gap-3">
              <input
                value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                className="flex-1 text-lg font-bold bg-slate-50 dark:bg-slate-800 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 outline-none"
              />
              <select
                value={draftCategory}
                onChange={(e) => setDraftCategory(e.target.value)}
                className="text-xs bg-slate-50 dark:bg-slate-800 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 outline-none"
              >
                <option>Architecture</option>
                <option>API Specs</option>
                <option>Onboarding</option>
                <option>SOPs</option>
                <option>Design</option>
              </select>
            </div>
            <textarea
              rows={12}
              value={draftContent}
              onChange={(e) => setDraftContent(e.target.value)}
              className="w-full text-sm font-mono bg-slate-50 dark:bg-slate-800 p-4 rounded-xl border border-slate-200 dark:border-slate-700 outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setEditing(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                onClick={handleSave}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700"
              >
                Save Document
              </button>
            </div>
          </div>
        ) : activeDoc ? (
          <div>
            <div className="flex items-start justify-between gap-4 pb-4 mb-5 border-b border-slate-100 dark:border-slate-800">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <span className="px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 text-[10px] font-bold">
                    {activeDoc.category}
                  </span>
                  <span className="text-xs font-mono text-slate-400">{activeDoc.version}</span>
                </div>
                <h2 className="text-xl font-bold">{activeDoc.title}</h2>
                <p className="text-xs text-slate-400 mt-1">
                  Updated {activeDoc.updatedAt} by {users.find((u) => u.id === activeDoc.authorId)?.name}
                </p>
              </div>
              {perms.canEditDocs && (
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => startEditDoc(activeDoc)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700"
                  >
                    <Edit3 className="w-3.5 h-3.5" /> Edit
                  </button>
                  <button
                    onClick={() => onDeleteDoc(activeDoc.id)}
                    aria-label="Delete document"
                    className="p-1.5 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
            <SimpleMarkdown content={activeDoc.content} />
          </div>
        ) : (
          <p className="text-center py-12 text-xs text-slate-400">Select or create a document.</p>
        )}
      </div>
    </div>
  );
}
