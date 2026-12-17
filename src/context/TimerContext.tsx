import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ActiveTimer, Task } from '../types';
import { api } from '../services/api';
import { useWorkspace } from './WorkspaceContext';

interface TimerContextValue {
  activeTimer: ActiveTimer | null;
  startTimer: (projectId: string, task: Task) => void;
  stopTimer: () => Promise<void>;
  cancelTimerIfTask: (taskId: string) => void;
}

const TimerContext = createContext<TimerContextValue | null>(null);

/**
 * Isolated 1-second timer provider so ticking elapsed seconds NEVER triggers
 * full-application re-renders of Kanban boards, Gantt timelines, or Markdown docs.
 */
export function TimerProvider({ children }: { children: React.ReactNode }) {
  const { currentUser, perms, applyWorkspace, addToast } = useWorkspace();
  const [activeTimer, setActiveTimer] = useState<ActiveTimer | null>(null);
  const currentUserId = currentUser?.id ?? null;
  const [timerOwnerId, setTimerOwnerId] = useState<string | null>(currentUserId);
  if (timerOwnerId !== currentUserId) {
    setTimerOwnerId(currentUserId);
    if (activeTimer) setActiveTimer(null);
  }

  const effectiveTimer = currentUser && timerOwnerId === currentUser.id ? activeTimer : null;
  const isRunning = Boolean(effectiveTimer);
  useEffect(() => {
    if (!isRunning) return;
    const interval = setInterval(() => {
      setActiveTimer((prev) =>
        prev ? { ...prev, elapsedSec: Math.max(0, Math.floor((Date.now() - prev.startedAt) / 1000)) } : null
      );
    }, 1000);
    return () => clearInterval(interval);
  }, [isRunning]);

  const stopTimer = useCallback(async () => {
    if (!effectiveTimer || !currentUser) return;
    const snapshot = effectiveTimer;
    setActiveTimer(null);
    const loggedHours = Math.max(0.25, Number((snapshot.elapsedSec / 3600).toFixed(2)));
    try {
      const res = await api.addTimeLog(snapshot.projectId, snapshot.taskId, {
        hours: loggedHours,
        note: 'Tracked via live timer',
        billable: true,
      });
      applyWorkspace(res.workspace);
      addToast(`Logged ${loggedHours}h to ${snapshot.taskKey}`, 'success');
      if (res.triggered.length > 0) {
        addToast(`Automation ran: ${res.triggered[0]}`, 'info');
      }
    } catch (err) {
      setActiveTimer((prev) => prev ?? snapshot);
      addToast(err instanceof Error ? err.message : 'Failed to save timer log', 'error');
    }
  }, [effectiveTimer, currentUser, applyWorkspace, addToast]);

  const startTimer = useCallback(
    (projectId: string, task: Task) => {
      if (!perms.canLogTime) {
        addToast('Time tracking is restricted for Viewer role', 'error');
        return;
      }
      if (effectiveTimer) {
        void stopTimer();
      }
      setActiveTimer({
        projectId,
        taskId: task.id,
        taskKey: task.key,
        startedAt: Date.now(),
        elapsedSec: 0,
      });
      addToast(`Timer started for ${task.key}`, 'success');
    },
    [perms.canLogTime, effectiveTimer, stopTimer, addToast]
  );

  const cancelTimerIfTask = useCallback((taskId: string) => {
    setActiveTimer((prev) => (prev && prev.taskId === taskId ? null : prev));
  }, []);

  const value = useMemo(
    () => ({ activeTimer: effectiveTimer, startTimer, stopTimer, cancelTimerIfTask }),
    [effectiveTimer, startTimer, stopTimer, cancelTimerIfTask]
  );

  return <TimerContext.Provider value={value}>{children}</TimerContext.Provider>;
}

export function useTimer(): TimerContextValue {
  const ctx = useContext(TimerContext);
  if (!ctx) throw new Error('useTimer must be used within TimerProvider');
  return ctx;
}
