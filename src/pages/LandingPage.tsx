import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Code2, Eye, Globe, KeyRound, Layers, Terminal } from 'lucide-react';
import { PublicLayout } from '../layouts/PublicLayout';
import { useAuth } from '../contexts/AuthContext';

const SAMPLE_PROMPTS = [
  {
    id: 'portfolio',
    label: 'Designer Portfolio',
    prompt: 'Create a minimalist black-and-white portfolio website for an architectural graphic designer with case studies and contact form.',
    files: ['index.html', 'work.html', 'contact.html', 'assets/css/style.css', 'assets/js/main.js'],
    previewTitle: 'Klara Vance — Visual Systems',
    previewTag: 'Editorial Portfolio · 5 Files · 18.4 KB',
  },
  {
    id: 'saas',
    label: 'Developer Tool Launch',
    prompt: 'Build a clean developer documentation and product launch site for a static edge routing engine with pricing table.',
    files: ['index.html', 'docs.html', 'changelog.html', 'assets/css/tokens.css', 'assets/js/nav.js'],
    previewTitle: 'RelayStatic — Zero-Config Edge',
    previewTag: 'Product & Docs · 5 Files · 22.1 KB',
  },
  {
    id: 'studio',
    label: 'Architecture Studio',
    prompt: 'Design a responsive multi-page studio site for an architectural firm featuring project grid, studio ethos, and inquiry page.',
    files: ['index.html', 'projects.html', 'studio.html', 'assets/css/grid.css', 'assets/js/gallery.js'],
    previewTitle: 'Nordic Form — Spatial Practice',
    previewTag: 'Multi-Page Studio · 5 Files · 19.8 KB',
  },
];

export function LandingPage() {
  const { firebaseUser } = useAuth();
  const navigate = useNavigate();
  const [selectedSample, setSelectedSample] = useState(SAMPLE_PROMPTS[0]);
  const [promptInput, setPromptInput] = useState(SAMPLE_PROMPTS[0].prompt);

  const handleLaunchBuilder = (e: React.FormEvent) => {
    e.preventDefault();
    const target = firebaseUser ? '/projects/new' : '/signup';
    navigate(target, { state: { initialPrompt: promptInput } });
  };

  return (
    <PublicLayout>
      {/* Hero Section: Base44 + Google AI Studio Monochrome Prompt Canvas */}
      <section className="border-b border-zinc-200 dark:border-zinc-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-16 lg:py-24">
          <div className="max-w-3xl">
            <p className="text-xs font-mono tracking-wide text-zinc-500 dark:text-zinc-400 mb-4">
              AI Website Builder · BYOK Studio · Static Slug Hosting
            </p>
            <h1 className="font-display text-4xl sm:text-5xl lg:text-6xl font-bold tracking-tight text-zinc-950 dark:text-zinc-50 leading-[1.06] [text-wrap:balance]">
              Prompt complete websites. Edit in Monaco. Publish to a live URL.
            </h1>
            <p className="mt-6 text-base sm:text-lg text-zinc-600 dark:text-zinc-400 leading-relaxed max-w-2xl">
              CraftSite gives you an integrated AI development studio and live multi-file builder. Generate sites with built-in AI models or bring your own API keys from OpenAI, Anthropic, OpenRouter, Radox AI, or custom gateways, inspect in a sandboxed viewport, and publish instantly.
            </p>
          </div>

          {/* Interactive Prompt Workbench */}
          <form
            onSubmit={handleLaunchBuilder}
            className="mt-10 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/50 p-4 sm:p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-zinc-200 dark:border-zinc-800">
              <div className="flex flex-wrap items-center gap-2">
                {SAMPLE_PROMPTS.map((sample) => (
                  <button
                    key={sample.id}
                    type="button"
                    onClick={() => {
                      setSelectedSample(sample);
                      setPromptInput(sample.prompt);
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      selectedSample.id === sample.id
                        ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950'
                        : 'bg-white dark:bg-zinc-950 text-zinc-700 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-900'
                    }`}
                  >
                    {sample.label}
                  </button>
                ))}
              </div>
              <span className="text-xs font-mono text-zinc-500 dark:text-zinc-400">
                Gemini · OpenAI · OpenRouter · Claude
              </span>
            </div>

            <div className="mt-4">
              <label htmlFor="hero-prompt" className="sr-only">
                Describe the website you want to build
              </label>
              <textarea
                id="hero-prompt"
                rows={4}
                value={promptInput}
                onChange={(e) => setPromptInput(e.target.value)}
                placeholder="Describe the website you want to generate..."
                className="w-full min-h-[104px] resize-none bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-lg p-4 text-sm text-zinc-950 dark:text-zinc-50 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="mt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-500 dark:text-zinc-400 font-mono">
                <span>Output: {selectedSample.files.join(' · ')}</span>
              </div>
              <div className="flex items-center gap-3">
                <Link
                  to="/pricing"
                  className="px-4 py-2.5 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-900 transition-colors whitespace-nowrap shrink-0"
                >
                  View Plans
                </Link>
                <button
                  type="submit"
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-xs font-semibold hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
                >
                  <span>{firebaseUser ? 'Create Project' : 'Start Building Free'}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </form>

          {/* Studio Snapshot Preview */}
          <div className="mt-10 grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            <div className="lg:col-span-4 rounded-xl border border-zinc-200 dark:border-zinc-800 p-5 bg-white dark:bg-zinc-950 flex flex-col justify-between">
              <div>
                <p className="text-xs font-mono text-zinc-500 dark:text-zinc-400">
                  Generated File Manifest
                </p>
                <h2 className="font-display text-lg font-semibold mt-1">
                  {selectedSample.previewTitle}
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                  {selectedSample.previewTag}
                </p>
                <ul className="mt-5 space-y-2 border-t border-zinc-200 dark:border-zinc-800 pt-4">
                  {selectedSample.files.map((f) => (
                    <li
                      key={f}
                      className="flex items-center justify-between text-xs font-mono py-1 text-zinc-700 dark:text-zinc-300"
                    >
                      <span>{f}</span>
                      <span className="text-zinc-400">ready</span>
                    </li>
                  ))}
                </ul>
              </div>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-6 pt-4 border-t border-zinc-200 dark:border-zinc-800">
                Both Live Streaming and File-by-File Manifest modes write directly into Firebase Realtime Database.
              </p>
            </div>

            <div className="lg:col-span-8 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/40 p-5 flex flex-col justify-between">
              <div className="flex items-center justify-between pb-3 border-b border-zinc-200 dark:border-zinc-800 text-xs font-mono text-zinc-500 dark:text-zinc-400">
                <span>https://craftsite.app/klara-vance</span>
                <span>Desktop · Tablet · Mobile</span>
              </div>
              <div className="py-10 px-4 sm:px-8 my-4 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950">
                <p className="text-xs font-mono text-blue-600 dark:text-blue-400 mb-2">
                  Sandboxed Preview Frame
                </p>
                <h3 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">
                  {selectedSample.previewTitle}
                </h3>
                <p className="text-sm text-zinc-600 dark:text-zinc-400 mt-3 max-w-lg leading-relaxed">
                  Multi-page HTML, CSS, JavaScript, and Base64 assets are bundled in-browser and served under your chosen slug with zero per-project server deployments.
                </p>
                <div className="mt-6 flex flex-wrap gap-3">
                  <span className="px-3.5 py-2 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-xs font-semibold">
                    Inspect Source
                  </span>
                  <span className="px-3.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-medium">
                    Publish Snapshot
                  </span>
                </div>
              </div>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Private project files remain protected by Firebase Security Rules; only published snapshots are publicly readable.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Capabilities Section */}
      <section id="builder" className="border-b border-zinc-200 dark:border-zinc-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-16 lg:py-20">
          <div className="max-w-2xl mb-12">
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">
              Built like an AI studio, organized like a hosting console.
            </h2>
            <p className="mt-3 text-sm sm:text-base text-zinc-600 dark:text-zinc-400">
              Every workflow from model discovery to ZIP extraction and slug moderation runs end-to-end.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            <div className="p-6 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950">
              <KeyRound className="w-5 h-5 mb-4 text-zinc-950 dark:text-zinc-50" />
              <h3 className="font-display text-base font-semibold">
                01. Bring Your Own AI Keys
              </h3>
              <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
                Connect Google Gemini, OpenAI, OpenRouter, or Anthropic Claude keys in session memory. Dynamically discover live models and test latency before generating.
              </p>
            </div>

            <div className="p-6 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950">
              <Terminal className="w-5 h-5 mb-4 text-zinc-950 dark:text-zinc-50" />
              <h3 className="font-display text-base font-semibold">
                02. Streaming & File-by-File Modes
              </h3>
              <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
                Stream live file operations via SSE or generate a structured file manifest first and build each file individually with retry controls.
              </p>
            </div>

            <div className="p-6 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950">
              <Layers className="w-5 h-5 mb-4 text-zinc-950 dark:text-zinc-50" />
              <h3 className="font-display text-base font-semibold">
                03. Provider-Independent Memory
              </h3>
              <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
                Switch freely between Gemini, Claude, OpenAI, or OpenRouter mid-project while preserving architectural decisions, manifests, and chat history.
              </p>
            </div>

            <div className="p-6 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950">
              <Code2 className="w-5 h-5 mb-4 text-zinc-950 dark:text-zinc-50" />
              <h3 className="font-display text-base font-semibold">
                04. Monaco Code Editor & ZIP Manager
              </h3>
              <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
                Browse syntax-highlighted source on Free, or unlock manual editing, version checkpoints, restore history, and ZIP export on Premium.
              </p>
            </div>

            <div className="p-6 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950">
              <Eye className="w-5 h-5 mb-4 text-zinc-950 dark:text-zinc-50" />
              <h3 className="font-display text-base font-semibold">
                05. Sandboxed Multi-Page Preview
              </h3>
              <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
                Test desktop, tablet, and mobile viewports inside an isolated iframe that resolves relative HTML links, CSS, JS, and Base64 assets.
              </p>
            </div>

            <div id="hosting" className="p-6 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950">
              <Globe className="w-5 h-5 mb-4 text-zinc-950 dark:text-zinc-50" />
              <h3 className="font-display text-base font-semibold">
                06. Instant Slug Publishing
              </h3>
              <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
                Claim unique normalized slugs like /myportfolio and publish multi-page snapshots directly from one static Vercel deployment.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Architecture Transparency Section */}
      <section id="architecture" className="bg-zinc-50 dark:bg-zinc-950">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-16 lg:py-20 grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          <div className="lg:col-span-5">
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">
              Honest browser-first architecture.
            </h2>
            <p className="mt-3 text-sm sm:text-base text-zinc-600 dark:text-zinc-400 leading-relaxed">
              CraftSite runs entirely on React, Vite, Firebase Authentication, and Firebase Realtime Database with zero hidden backend functions or secret key storage.
            </p>
            <div className="mt-6">
              <Link
                to="/signup"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-xs font-semibold"
              >
                <span>Create Free Account</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>

          <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="p-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/40">
              <h3 className="font-display text-sm font-semibold">Session-Memory API Keys</h3>
              <p className="mt-1.5 text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                Keys stay strictly in browser RAM during your session, never saved to RTDB or exported ZIPs, and are wiped immediately on logout.
              </p>
            </div>
            <div className="p-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/40">
              <h3 className="font-display text-sm font-semibold">Strict Quota Guardrails</h3>
              <p className="mt-1.5 text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                Base64 and UTF-8 byte limits are validated before every RTDB write for both individual uploads and ZIP extractions.
              </p>
            </div>
            <div className="p-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/40">
              <h3 className="font-display text-sm font-semibold">Role-Based Admin Rules</h3>
              <p className="mt-1.5 text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                Production RTDB Security Rules prevent ordinary users from granting themselves Premium, modifying plans, or editing audit logs.
              </p>
            </div>
            <div className="p-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/40">
              <h3 className="font-display text-sm font-semibold">Standalone SHTML Apps</h3>
              <p className="mt-1.5 text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                Includes self-contained User.html and Admin.html applications inside SHTML/ connected to the same Firebase project.
              </p>
            </div>
          </div>
        </div>
      </section>
    </PublicLayout>
  );
}
