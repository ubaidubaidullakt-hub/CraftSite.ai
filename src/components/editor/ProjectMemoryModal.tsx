import React, { useEffect, useState } from 'react';
import { Brain, X } from 'lucide-react';
import type { ProjectMemory } from '../../types/craftsite';
import { saveProjectMemory } from '../../services/firebase/rtdbService';

interface ProjectMemoryModalProps {
  open: boolean;
  onClose: () => void;
  uid: string;
  memory: ProjectMemory | null;
  onSaved: (next: ProjectMemory) => void;
}

export function ProjectMemoryModal({
  open,
  onClose,
  uid,
  memory,
  onSaved,
}: ProjectMemoryModalProps) {
  const [requirements, setRequirements] = useState('');
  const [summary, setSummary] = useState('');
  const [decisions, setDecisions] = useState('');
  const [preferences, setPreferences] = useState('');
  const [pending, setPending] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !memory) return;
    setRequirements(memory.originalRequirements || '');
    setSummary(memory.projectSummary || '');
    setDecisions((memory.designDecisions || []).join('\n'));
    setPreferences((memory.userPreferences || []).join('\n'));
    setPending((memory.pendingTasks || []).join('\n'));
  }, [open, memory]);

  if (!open || !memory) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const next: ProjectMemory = {
        ...memory,
        originalRequirements: requirements.trim(),
        projectSummary: summary.trim(),
        designDecisions: decisions
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
        userPreferences: preferences
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
        pendingTasks: pending
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
        updatedAt: Date.now(),
      };
      await saveProjectMemory(uid, memory.projectId, next);
      onSaved(next);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="memory-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60"
    >
      <div className="max-w-xl w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 space-y-4 max-h-[88vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Brain className="w-5 h-5" />
            <div>
              <h2 id="memory-modal-title" className="font-display text-lg font-bold">
                Persistent Project Memory
              </h2>
              <p className="text-xs text-zinc-500">
                Retained across Gemini, OpenAI, OpenRouter, and Claude switches
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close memory dialog"
            className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-950 dark:hover:text-zinc-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="space-y-3.5 text-xs">
          <div>
            <label htmlFor="mem-req" className="block font-medium mb-1">
              Original Requirements
            </label>
            <textarea
              id="mem-req"
              rows={2}
              value={requirements}
              onChange={(e) => setRequirements(e.target.value)}
              className="w-full p-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
            />
          </div>
          <div>
            <label htmlFor="mem-sum" className="block font-medium mb-1">
              Project Summary
            </label>
            <textarea
              id="mem-sum"
              rows={2}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              className="w-full p-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
            />
          </div>
          <div>
            <label htmlFor="mem-dec" className="block font-medium mb-1">
              Design & Architecture Decisions (one per line)
            </label>
            <textarea
              id="mem-dec"
              rows={3}
              value={decisions}
              onChange={(e) => setDecisions(e.target.value)}
              className="w-full p-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-mono"
            />
          </div>
          <div>
            <label htmlFor="mem-pref" className="block font-medium mb-1">
              User Preferences (one per line)
            </label>
            <textarea
              id="mem-pref"
              rows={2}
              value={preferences}
              onChange={(e) => setPreferences(e.target.value)}
              className="w-full p-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-mono"
            />
          </div>
          <div>
            <label htmlFor="mem-pending" className="block font-medium mb-1">
              Pending Tasks (one per line)
            </label>
            <textarea
              id="mem-pending"
              rows={2}
              value={pending}
              onChange={(e) => setPending(e.target.value)}
              className="w-full p-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-mono"
            />
          </div>

          <div className="pt-2 flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold"
            >
              {saving ? 'Saving…' : 'Save Memory'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
