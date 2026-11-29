import { useState } from 'react';
import { Check, HelpCircle, Play, Send } from 'lucide-react';
import type { ClarificationQuestion } from '../../types/craftsite';

interface ClarificationCardProps {
  questions: ClarificationQuestion[];
  answered?: boolean;
  disabled?: boolean;
  onSubmitAnswers: (formattedPrompt: string) => void;
  onProceedWithDefaults: () => void;
}

export function ClarificationCard({
  questions,
  answered = false,
  disabled = false,
  onSubmitAnswers,
  onProceedWithDefaults,
}: ClarificationCardProps) {
  const [selectedMap, setSelectedMap] = useState<Record<string, string[]>>({});
  const [customMap, setCustomMap] = useState<Record<string, string>>({});
  const [submittedLocally, setSubmittedLocally] = useState(false);

  const isLocked = answered || submittedLocally || disabled;

  const toggleOption = (q: ClarificationQuestion, option: string) => {
    if (isLocked) return;
    setSelectedMap((prev) => {
      const current = prev[q.id] || [];
      if (q.multiSelect) {
        const exists = current.includes(option);
        return {
          ...prev,
          [q.id]: exists
            ? current.filter((o) => o !== option)
            : [...current, option],
        };
      }
      return {
        ...prev,
        [q.id]: current.includes(option) ? [] : [option],
      };
    });
  };

  const handleSubmit = () => {
    if (isLocked) return;
    const lines = questions.map((q, idx) => {
      const picked = selectedMap[q.id] || [];
      const custom = (customMap[q.id] || '').trim();
      const parts = [...picked, ...(custom ? [custom] : [])];
      const answer =
        parts.length > 0
          ? parts.join(', ')
          : q.recommendedOption || q.options[0] || 'Use sensible default';
      return `${idx + 1}. ${q.question} -> ${answer}`;
    });
    setSubmittedLocally(true);
    onSubmitAnswers(
      `Here are my answers to your clarification questions — please proceed with building now:\n${lines.join('\n')}`
    );
  };

  const handleDefaults = () => {
    if (isLocked) return;
    setSubmittedLocally(true);
    onProceedWithDefaults();
  };

  return (
    <div
      data-testid="clarification-card"
      className="rounded-xl border border-blue-200 dark:border-blue-900/70 bg-blue-50/40 dark:bg-blue-950/20 overflow-hidden text-xs"
    >
      <div className="px-3.5 py-2.5 border-b border-blue-200/80 dark:border-blue-900/60 bg-white/90 dark:bg-zinc-950/90 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <HelpCircle className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
          <span className="font-semibold text-zinc-950 dark:text-zinc-50 truncate">
            {answered || submittedLocally
              ? 'Clarification Answers Submitted'
              : 'Quick Clarification Before Building'}
          </span>
        </div>
        <span className="text-[10px] font-mono tabular-nums text-zinc-500 shrink-0">
          {questions.length} question{questions.length === 1 ? '' : 's'}
        </span>
      </div>

      <div className="p-3.5 space-y-4">
        {questions.map((q, idx) => {
          const picked = selectedMap[q.id] || [];
          return (
            <div key={q.id || `q-${idx}`} className="space-y-2">
              <p className="font-medium text-zinc-900 dark:text-zinc-100 leading-snug">
                {idx + 1}. {q.question}
                {q.multiSelect && (
                  <span className="ml-1.5 text-[10px] font-mono text-zinc-500">
                    (multi-select)
                  </span>
                )}
              </p>

              {q.options.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {q.options.map((opt) => {
                    const isPicked = picked.includes(opt);
                    const isRecommended = q.recommendedOption === opt;
                    return (
                      <button
                        key={opt}
                        type="button"
                        disabled={isLocked}
                        onClick={() => toggleOption(q, opt)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-left text-[11px] font-medium transition-colors min-h-[34px] ${
                          isPicked
                            ? 'border-zinc-950 bg-zinc-950 text-white dark:border-white dark:bg-white dark:text-zinc-950'
                            : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-900 disabled:opacity-60'
                        }`}
                      >
                        {isPicked && <Check className="w-3 h-3 shrink-0" />}
                        <span>
                          {opt}
                          {isRecommended && !isPicked ? ' (Recommended)' : ''}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {q.allowCustom !== false && !isLocked && (
                <input
                  type="text"
                  value={customMap[q.id] || ''}
                  onChange={(e) =>
                    setCustomMap((prev) => ({ ...prev, [q.id]: e.target.value }))
                  }
                  placeholder="Optional custom detail or preference…"
                  aria-label={`Custom answer for ${q.question}`}
                  className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-[11px] focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              )}
            </div>
          );
        })}

        {!(answered || submittedLocally) && (
          <div className="pt-2 border-t border-blue-200/70 dark:border-blue-900/50 flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              disabled={disabled}
              onClick={handleDefaults}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-[11px] font-semibold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-900 disabled:opacity-40"
            >
              <Play className="w-3 h-3" />
              <span>Proceed with Defaults</span>
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={handleSubmit}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-[11px] font-semibold hover:opacity-90 disabled:opacity-40"
            >
              <Send className="w-3 h-3" />
              <span>Submit Answers &amp; Build</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
