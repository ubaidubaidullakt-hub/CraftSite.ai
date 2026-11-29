import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Check,
  Copy,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';
import { AI_PROVIDERS, apiKeyVault } from '../../services/ai/providers';
import type { PromptEnhancerStyle } from '../../types/craftsite';
import { buildPromptEnhancerPayload } from '../../utils/promptOrchestrator';

const ENHANCER_STYLES: PromptEnhancerStyle[] = [
  'Standard',
  'Detailed',
  'Technical',
  'UI/UX Focused',
  'Bug Fix',
  'Feature Implementation',
];

interface PromptEnhancerModalProps {
  open: boolean;
  onClose: () => void;
  originalPrompt: string;
  defaultStyle?: PromptEnhancerStyle;
  projectName: string;
  existingFilePaths: string[];
  onApplyPrompt: (enhancedText: string, mode: 'replace' | 'insert') => void;
}

export function PromptEnhancerModal({
  open,
  onClose,
  originalPrompt,
  defaultStyle = 'Standard',
  projectName,
  existingFilePaths,
  onApplyPrompt,
}: PromptEnhancerModalProps) {
  const [style, setStyle] = useState<PromptEnhancerStyle>(defaultStyle);
  const [enhancedText, setEnhancedText] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [geminiModel, setGeminiModel] = useState('');

  const runGeminiEnhancement = async (selectedStyle: PromptEnhancerStyle) => {
    if (!originalPrompt.trim()) {
      setError('Enter a prompt first before enhancing.');
      return;
    }

    setLoading(true);
    setError(null);

    try {
      // Strictly Google Gemini ONLY — never fallback to OpenAI, OpenRouter, or Anthropic
      const session = apiKeyVault.get('gemini');
      const geminiKey = session?.apiKey || '';
      let modelToUse = session?.selectedModel || '';

      if (!session || !session.verified || session.models.length === 0) {
        const models = await AI_PROVIDERS.gemini.listModels(geminiKey);
        const compatible = models.filter((m) => m.isCompatibleForCodeGen !== false);
        modelToUse =
          compatible.find((m) => m.id === 'gemini-4-hydrogen')?.id ||
          compatible[0]?.id ||
          models[0]?.id ||
          '';
        if (models.length > 0) {
          apiKeyVault.set('gemini', {
            apiKey: geminiKey,
            verified: true,
            models,
            selectedModel: modelToUse,
          });
        }
      }

      if (!modelToUse) {
        throw new Error(
          'No compatible Google Gemini model is currently available on the server. Check Settings → Secrets (GEMINI_API_KEY) or enter a custom Gemini key.'
        );
      }

      setGeminiModel(modelToUse);
      const payload = buildPromptEnhancerPayload({
        rawPrompt: originalPrompt,
        style: selectedStyle,
        projectName,
        existingFilePaths,
      });

      const response = await AI_PROVIDERS.gemini.generate({
        apiKey: geminiKey,
        model: modelToUse,
        systemInstruction: payload.systemInstruction,
        messages: payload.messages,
        thinkingLevel: 'DEFAULT',
      });

      const cleaned = response.text
        .trim()
        .replace(/^```[a-z]*\n?/i, '')
        .replace(/```$/i, '')
        .trim();

      if (!cleaned) {
        throw new Error('Google Gemini returned an empty enhanced prompt.');
      }

      setEnhancedText(cleaned);
    } catch (err) {
      setError(AI_PROVIDERS.gemini.normalizeError(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) {
      setStyle(defaultStyle);
      setEnhancedText('');
      setError(null);
      setCopied(false);
      void runGeminiEnhancement(defaultStyle);
    }
  }, [open]);

  if (!open) return null;

  const handleCopy = async () => {
    if (!enhancedText.trim()) return;
    await navigator.clipboard.writeText(enhancedText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="prompt-enhancer-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60"
    >
      <div className="max-w-2xl w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 space-y-4 max-h-[90vh] flex flex-col shadow-xl">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Sparkles className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            <div>
              <h2 id="prompt-enhancer-title" className="font-display text-lg font-bold">
                Prompt Enhancer
              </h2>
              <p className="text-xs text-zinc-500">
                Powered exclusively by Google Gemini{geminiModel ? ` (${geminiModel})` : ''} · Shortcut: Ctrl + Shift + E
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close prompt enhancer"
            className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-950 dark:hover:text-zinc-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Style Selector & Regenerate */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-zinc-200 dark:border-zinc-800">
          <div className="flex flex-wrap gap-1.5">
            {ENHANCER_STYLES.map((st) => (
              <button
                key={st}
                type="button"
                disabled={loading}
                onClick={() => {
                  setStyle(st);
                  void runGeminiEnhancement(st);
                }}
                className={`px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors ${
                  style === st
                    ? 'border-zinc-950 dark:border-white bg-zinc-950 text-white dark:bg-white dark:text-zinc-950'
                    : 'border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-900'
                }`}
              >
                {st}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={() => runGeminiEnhancement(style)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-zinc-200 dark:border-zinc-800 text-[11px] font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-900 disabled:opacity-50"
          >
            <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
            <span>Regenerate</span>
          </button>
        </div>

        <div className="p-2.5 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-[11px]">
          <span className="font-semibold text-zinc-500 uppercase tracking-wider">Original Prompt: </span>
          <span className="text-zinc-700 dark:text-zinc-300">{originalPrompt}</span>
        </div>

        {error && (
          <div
            role="alert"
            className="p-3.5 rounded-lg border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300 space-y-2"
          >
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
            <p className="text-[11px]">
              Prompt Enhancer requires Google Gemini and will never silently substitute another provider.{' '}
              <Link to="/settings/api-keys" onClick={onClose} className="underline font-semibold">
                Check Gemini Status →
              </Link>
            </p>
          </div>
        )}

        <div className="flex-1 flex flex-col min-h-[200px]">
          <label
            htmlFor="enhanced-prompt-editor"
            className="text-xs font-semibold mb-1.5"
          >
            Enhanced Specification (Editable Preview — will not send automatically)
          </label>
          {loading ? (
            <div className="flex-1 min-h-[200px] rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 flex items-center justify-center gap-2 text-xs text-zinc-500">
              <RefreshCw className="w-4 h-4 animate-spin" />
              <span>Enhancing prompt with Google Gemini ({style})…</span>
            </div>
          ) : (
            <textarea
              id="enhanced-prompt-editor"
              rows={9}
              value={enhancedText}
              onChange={(e) => setEnhancedText(e.target.value)}
              placeholder="Enhanced prompt appears here for your review and editing…"
              className="flex-1 w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-3 text-xs leading-relaxed focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800">
          <button
            type="button"
            disabled={!enhancedText.trim()}
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-900 disabled:opacity-40"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-3.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-semibold"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={loading || !enhancedText.trim()}
              onClick={() => {
                onApplyPrompt(enhancedText.trim(), 'insert');
                onClose();
              }}
              className="h-9 px-3.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-900 disabled:opacity-40"
            >
              Insert Enhanced Prompt
            </button>
            <button
              type="button"
              disabled={loading || !enhancedText.trim()}
              onClick={() => {
                onApplyPrompt(enhancedText.trim(), 'replace');
                onClose();
              }}
              className="h-9 px-4 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-xs font-semibold hover:opacity-90 disabled:opacity-40"
            >
              Replace Original
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
