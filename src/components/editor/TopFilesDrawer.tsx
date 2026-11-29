import React from 'react';
import {
  Archive,
  FolderPlus,
  Layers,
  Plus,
  Upload,
  X,
} from 'lucide-react';
import type { PlanLimits, ProjectFile } from '../../types/craftsite';
import { WEBSITE_STACK_PRESETS } from '../../constants/stackTemplates';
import type { WebsiteStackPreset } from '../../utils/modelOptimization';
import { FileTreeExplorer } from './FileTreeExplorer';
import { StorageQuotaMeter } from './StorageQuotaMeter';

interface TopFilesDrawerProps {
  open: boolean;
  onClose: () => void;
  files: ProjectFile[];
  limits: PlanLimits;
  activeFilePath: string;
  selectedFolder: string;
  fileSearch: string;
  fileError: string | null;
  targetStack: WebsiteStackPreset;
  onFileSearchChange: (q: string) => void;
  onSelectFolder: (folder: string) => void;
  onOpenFile: (path: string) => void;
  onNewFile: (folder: string) => void;
  onNewFolder: (folder: string) => void;
  onRenameOrMove: (entry: ProjectFile) => void;
  onCopyFile: (entry: ProjectFile) => void;
  onDeleteEntry: (entry: ProjectFile) => void;
  onDownloadFile: (entry: ProjectFile) => void;
  onDropMove: (src: string, dest: string) => void;
  onTriggerUploadFiles: () => void;
  onTriggerUploadZip: () => void;
  onExportZip: () => void;
  onLoadStarterStack: (stack: Exclude<WebsiteStackPreset, 'auto'>) => void;
}

export function TopFilesDrawer({
  open,
  onClose,
  files,
  limits,
  activeFilePath,
  selectedFolder,
  fileSearch,
  fileError,
  targetStack,
  onFileSearchChange,
  onSelectFolder,
  onOpenFile,
  onNewFile,
  onNewFolder,
  onRenameOrMove,
  onCopyFile,
  onDeleteEntry,
  onDownloadFile,
  onDropMove,
  onTriggerUploadFiles,
  onTriggerUploadZip,
  onExportZip,
  onLoadStarterStack,
}: TopFilesDrawerProps) {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-label="Project Files and Starter Stacks"
      className="fixed inset-0 z-50 flex items-start justify-center pt-12 sm:pt-14 px-3 bg-black/40 backdrop-blur-[1px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-4xl rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 shadow-2xl overflow-hidden flex flex-col max-h-[82vh]">
        {/* Header */}
        <div className="px-4 py-2.5 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/80 dark:bg-zinc-900/60 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-zinc-700 dark:text-zinc-200">
              Project Files Explorer
            </span>
            <span className="text-[11px] font-mono text-zinc-500 tabular-nums">
              {files.filter((f) => f.type === 'file').length} files ·{' '}
              {files.filter((f) => f.type === 'folder').length} folders
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => onNewFile(selectedFolder)}
              className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-[11px] font-medium hover:bg-zinc-100 dark:hover:bg-zinc-900"
            >
              <Plus className="w-3 h-3" />
              <span>File</span>
            </button>
            <button
              type="button"
              onClick={() => onNewFolder(selectedFolder)}
              className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-[11px] font-medium hover:bg-zinc-100 dark:hover:bg-zinc-900"
            >
              <FolderPlus className="w-3 h-3" />
              <span>Folder</span>
            </button>
            <button
              type="button"
              onClick={onTriggerUploadFiles}
              className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-[11px] font-medium hover:bg-zinc-100 dark:hover:bg-zinc-900"
            >
              <Upload className="w-3 h-3" />
              <span>Upload</span>
            </button>
            <button
              type="button"
              onClick={onTriggerUploadZip}
              className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-[11px] font-medium hover:bg-zinc-100 dark:hover:bg-zinc-900"
            >
              <Archive className="w-3 h-3" />
              <span>Import ZIP</span>
            </button>
            <button
              type="button"
              onClick={onExportZip}
              className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-[11px] font-medium hover:bg-zinc-100 dark:hover:bg-zinc-900"
            >
              <Archive className="w-3 h-3" />
              <span>Export ZIP</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close files drawer"
              className="p-1.5 rounded-md hover:bg-zinc-200 dark:hover:bg-zinc-800 text-zinc-500"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body Grid: File Tree + Quick Starter Stack Loader */}
        <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-12 overflow-hidden">
          <div className="md:col-span-7 flex flex-col min-h-0 border-b md:border-b-0 md:border-r border-zinc-200 dark:border-zinc-800">
            {fileError && (
              <div className="p-2.5 bg-red-50 dark:bg-red-950/40 border-b border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                {fileError}
              </div>
            )}
            <FileTreeExplorer
              files={files}
              activeFilePath={activeFilePath}
              selectedFolder={selectedFolder}
              searchQuery={fileSearch}
              onSearchChange={onFileSearchChange}
              onSelectFolder={onSelectFolder}
              onOpenFile={(path) => {
                onOpenFile(path);
                onClose();
              }}
              onNewFile={onNewFile}
              onNewFolder={onNewFolder}
              onRenameOrMove={onRenameOrMove}
              onCopyFile={onCopyFile}
              onDeleteEntry={onDeleteEntry}
              onDownloadFile={onDownloadFile}
              onDropMove={onDropMove}
            />
          </div>

          <div className="md:col-span-5 p-4 overflow-y-auto space-y-4 bg-zinc-50/40 dark:bg-zinc-900/20">
            <StorageQuotaMeter
              files={files}
              limits={limits}
              variant="full"
              onInspectFile={(path) => {
                onOpenFile(path);
                onClose();
              }}
            />

            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                <Layers className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                <span>Load Multi-Framework Starter Kit</span>
              </div>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed">
                Quickly scaffold clean entry files for any web runtime. Existing files matching starter paths will be updated with automatic version backup.
              </p>
              <div className="grid grid-cols-1 gap-1.5">
                {WEBSITE_STACK_PRESETS.filter((s) => s.id !== 'auto').map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      onLoadStarterStack(preset.id as Exclude<WebsiteStackPreset, 'auto'>);
                      onClose();
                    }}
                    className={`p-2.5 rounded-lg border text-left transition-colors ${
                      targetStack === preset.id
                        ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/30'
                        : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 hover:bg-zinc-50 dark:hover:bg-zinc-900'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold">{preset.label}</span>
                      <span className="text-[10px] font-mono text-blue-600 dark:text-blue-400">
                        Load →
                      </span>
                    </div>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 line-clamp-2">
                      {preset.description}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
