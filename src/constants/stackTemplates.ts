import type { WebsiteStackPreset } from '../utils/modelOptimization';

export interface StackPresetMeta {
  id: WebsiteStackPreset;
  label: string;
  shortLabel: string;
  description: string;
  promptHint: string;
}

export const WEBSITE_STACK_PRESETS: StackPresetMeta[] = [
  {
    id: 'auto',
    label: 'Auto Detect',
    shortLabel: 'Auto',
    description: 'Matches existing project files or selects the best web stack automatically.',
    promptHint: '',
  },
  {
    id: 'html-static',
    label: 'HTML / CSS / JS',
    shortLabel: 'HTML/JS',
    description: 'Multi-page semantic HTML5, modern CSS3, and modular vanilla JavaScript.',
    promptHint:
      'Build using clean multi-file semantic HTML5 (index.html), modern CSS3 (assets/css/style.css), and vanilla ES6 JavaScript (assets/js/main.js).',
  },
  {
    id: 'react-vite',
    label: 'React + Vite + TSX',
    shortLabel: 'React TSX',
    description: 'Component-driven React 19 + TypeScript/TSX app bundled live in-browser.',
    promptHint:
      'Build a modular React + Vite TypeScript web application with index.html (<script type="module" src="/src/main.tsx"></script>), src/main.tsx, src/App.tsx, src/index.css, and clean src/components/*.tsx modules. You may import react, react-dom/client, and lucide-react.',
  },
  {
    id: 'tailwind-landing',
    label: 'Tailwind Modern Web',
    shortLabel: 'Tailwind',
    description: 'Rapid utility-styled responsive website using Tailwind CSS + interactive JS/JSX.',
    promptHint:
      'Build a responsive website styled with Tailwind CSS utility classes (including https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4 in HTML or clean CSS) and crisp interactive JavaScript.',
  },
  {
    id: 'threejs-app',
    label: 'Three.js / 3D Canvas',
    shortLabel: '3D / Canvas',
    description: 'Interactive WebGL / Three.js / HTML5 Canvas 3D scenes, visualizations, and games.',
    promptHint:
      'Build an interactive 3D / WebGL / Canvas web experience using ES modules (import * as THREE from "three") or high-DPI HTML5 Canvas with responsive resize handling and interactive controls.',
  },
];

export function buildStarterTemplateFiles(
  stack: Exclude<WebsiteStackPreset, 'auto'>,
  projectName: string
): Array<{ path: string; content: string }> {
  const safeName = projectName.trim() || 'CraftSite App';

  if (stack === 'react-vite') {
    return [
      {
        path: 'index.html',
        content: `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeName}</title>
  <script src="https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4"></script>
</head>
<body class="bg-white text-zinc-950 antialiased">
  <div id="root"></div>
  <script type="module" src="/src/main.tsx"></script>
</body>
</html>`,
      },
      {
        path: 'src/index.css',
        content: `body {
  margin: 0;
  font-family: system-ui, -apple-system, sans-serif;
}`,
      },
      {
        path: 'src/App.tsx',
        content: `import React, { useState } from 'react';
import { Sparkles, ArrowRight } from 'lucide-react';

export default function App() {
  const [count, setCount] = useState(0);

  return (
    <div className="min-h-screen bg-zinc-50 text-zinc-950 flex flex-col items-center justify-center p-6">
      <div className="max-w-xl w-full rounded-2xl border border-zinc-200 bg-white p-8 shadow-sm space-y-6">
        <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-blue-600">
          <Sparkles className="w-4 h-4" />
          <span>React + TypeScript Workspace</span>
        </div>
        <h1 className="text-3xl font-bold tracking-tight">${safeName}</h1>
        <p className="text-sm text-zinc-600 leading-relaxed">
          Your React + Vite TSX sandbox is running live. Prompt CraftSite AI to build components, dashboards, or interactive apps.
        </p>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setCount((c) => c + 1)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-zinc-950 text-white text-sm font-semibold hover:opacity-90"
          >
            <span>Interactive Counter: {count}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}`,
      },
      {
        path: 'src/main.tsx',
        content: `import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
}`,
      },
    ];
  }

  if (stack === 'tailwind-landing') {
    return [
      {
        path: 'index.html',
        content: `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeName}</title>
  <script src="https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4"></script>
</head>
<body class="bg-slate-950 text-slate-50 antialiased">
  <header class="border-b border-slate-800/80 px-6 py-4 flex items-center justify-between max-w-6xl mx-auto">
    <span class="font-bold tracking-tight text-lg">${safeName}</span>
    <a href="#features" class="text-sm text-slate-300 hover:text-white">Features</a>
  </header>
  <main class="max-w-6xl mx-auto px-6 py-20 space-y-12">
    <section class="max-w-2xl space-y-5">
      <h1 class="text-4xl sm:text-5xl font-bold tracking-tight leading-tight">${safeName}</h1>
      <p class="text-slate-400 text-base leading-relaxed">Built with Tailwind CSS utility styling. Describe any layout, theme, or interactive flow in the AI builder.</p>
    </section>
  </main>
</body>
</html>`,
      },
    ];
  }

  if (stack === 'threejs-app') {
    return [
      {
        path: 'index.html',
        content: `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeName} · 3D Scene</title>
  <style>
    html, body { margin: 0; padding: 0; overflow: hidden; background: #09090b; color: #fafafa; font-family: system-ui, sans-serif; }
    #hud { position: fixed; top: 16px; left: 16px; padding: 10px 14px; background: rgba(9,9,11,0.72); border: 1px solid rgba(255,255,255,0.14); border-radius: 10px; font-size: 13px; backdrop-filter: blur(8px); }
  </style>
</head>
<body>
  <div id="hud"><strong>${safeName}</strong> · Interactive 3D WebGL</div>
  <script type="module" src="/src/main.js"></script>
</body>
</html>`,
      },
      {
        path: 'src/main.js',
        content: `import * as THREE from 'three';

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 100);
camera.position.z = 3.5;

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
document.body.appendChild(renderer.domElement);

const geometry = new THREE.TorusKnotGeometry(0.9, 0.28, 128, 24);
const material = new THREE.MeshStandardMaterial({ color: 0x3b82f6, metalness: 0.45, roughness: 0.25 });
const mesh = new THREE.Mesh(geometry, material);
scene.add(mesh);

const light1 = new THREE.DirectionalLight(0xffffff, 2.2);
light1.position.set(3, 4, 5);
scene.add(light1);
scene.add(new THREE.AmbientLight(0x94a3b8, 0.8));

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

function animate() {
  requestAnimationFrame(animate);
  mesh.rotation.x += 0.008;
  mesh.rotation.y += 0.012;
  renderer.render(scene, camera);
}
animate();`,
      },
    ];
  }

  return [
    {
      path: 'index.html',
      content: `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeName}</title>
  <link rel="stylesheet" href="assets/css/style.css" />
</head>
<body>
  <main class="container">
    <h1>${safeName}</h1>
    <p>Ready to build. Describe what you want in CraftSite Studio.</p>
  </main>
  <script src="assets/js/main.js"></script>
</body>
</html>`,
    },
    {
      path: 'assets/css/style.css',
      content: `body { font-family: system-ui, sans-serif; margin: 0; background: #ffffff; color: #09090b; }
.container { max-width: 960px; margin: 0 auto; padding: 64px 24px; }`,
    },
    {
      path: 'assets/js/main.js',
      content: `document.addEventListener('DOMContentLoaded', () => { console.info('Ready'); });`,
    },
  ];
}
