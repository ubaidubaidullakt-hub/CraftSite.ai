import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FileCode2,
  Folder,
  FolderOpen,
  FolderPlus,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import type { ProjectFile } from '../../types/craftsite';
import { formatBytes } from '../../utils/quotaEngine';

interface FileTreeExplorerProps {
  files: ProjectFile[];
  activeFilePath: string;
  selectedFolder: string;
  searchQuery: string;
  onSearchChange: (value: string) => void;
  onSelectFolder: (folderPath: string) => void;
  onOpenFile: (filePath: string) => void;
  onNewFile: (parentFolder: string) => void;
  onNewFolder: (parentFolder: string) => void;
  onRenameOrMove: (entry: ProjectFile) => void;
  onCopyFile: (entry: ProjectFile) => void;
  onDeleteEntry: (entry: ProjectFile) => void;
  onDownloadFile: (entry: ProjectFile) => void;
  onDropMove: (sourcePath: string, destinationFolder: string) => void;
}

interface TreeNode {
  name: string;
  path: string;
  type: 'folder' | 'file';
  entry?: ProjectFile;
  children: TreeNode[];
}

function buildFileTree(files: ProjectFile[]): TreeNode[] {
  const root: TreeNode = {
    name: '',
    path: '',
    type: 'folder',
    children: [],
  };

  const map = new Map<string, TreeNode>();
  map.set('', root);

  const ensureFolder = (folderPath: string, entry?: ProjectFile): TreeNode => {
    const existing = map.get(folderPath);
    if (existing) {
      if (entry && !existing.entry) existing.entry = entry;
      return existing;
    }
    const parts = folderPath.split('/');
    const name = parts[parts.length - 1];
    const parentPath = parts.slice(0, -1).join('/');
    const parent = parentPath ? ensureFolder(parentPath) : root;
    const node: TreeNode = {
      name,
      path: folderPath,
      type: 'folder',
      entry,
      children: [],
    };
    parent.children.push(node);
    map.set(folderPath, node);
    return node;
  };

  for (const f of files) {
    if (f.type === 'folder') {
      ensureFolder(f.path, f);
    } else {
      const parts = f.path.split('/');
      const parentPath = parts.slice(0, -1).join('/');
      const parent = parentPath ? ensureFolder(parentPath) : root;
      if (!parent.children.some((c) => c.path === f.path && c.type === 'file')) {
        parent.children.push({
          name: parts[parts.length - 1],
          path: f.path,
          type: 'file',
          entry: f,
          children: [],
        });
      }
    }
  }

  const sortNodes = (nodes: TreeNode[]) => {
    nodes.sort((a, b) => {
      if (a.type !== b.type) return a.type === 'folder' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    for (const n of nodes) {
      if (n.children.length > 0) sortNodes(n.children);
    }
  };

  sortNodes(root.children);
  return root.children;
}

export function FileTreeExplorer({
  files,
  activeFilePath,
  selectedFolder,
  searchQuery,
  onSearchChange,
  onSelectFolder,
  onOpenFile,
  onNewFile,
  onNewFolder,
  onRenameOrMove,
  onCopyFile,
  onDeleteEntry,
  onDownloadFile,
  onDropMove,
}: FileTreeExplorerProps) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({
    assets: true,
    'assets/css': true,
    'assets/js': true,
  });
  const [dragOverPath, setDragOverPath] = useState<string | null>(null);

  const treeNodes = useMemo(() => buildFileTree(files), [files]);

  const searchMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return null;
    return files.filter((f) => f.path.toLowerCase().includes(q));
  }, [files, searchQuery]);

  const toggleFolder = (folderPath: string) => {
    setExpanded((prev) => ({
      ...prev,
      [folderPath]: prev[folderPath] === undefined ? false : !prev[folderPath],
    }));
    onSelectFolder(folderPath);
  };

  const breadcrumbs = selectedFolder ? selectedFolder.split('/') : [];

  const handleDragStart = (e: React.DragEvent, path: string) => {
    e.dataTransfer.setData('text/craftsite-path', path);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDropOnFolder = (e: React.DragEvent, destFolder: string) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOverPath(null);
    const sourcePath = e.dataTransfer.getData('text/craftsite-path');
    if (!sourcePath) return;
    if (sourcePath === destFolder || destFolder.startsWith(`${sourcePath}/`)) {
      return;
    }
    onDropMove(sourcePath, destFolder);
  };

  const renderNode = (node: TreeNode, depth: number) => {
    const isFolder = node.type === 'folder';
    const isOpen = isFolder ? expanded[node.path] !== false : false;
    const isSelected = isFolder
      ? selectedFolder === node.path
      : activeFilePath === node.path;
    const isDragTarget = isFolder && dragOverPath === node.path;
    const entry = node.entry;

    return (
      <div key={`${node.type}:${node.path}`}>
        <div
          draggable={Boolean(entry)}
          onDragStart={(e) => entry && handleDragStart(e, entry.path)}
          onDragOver={(e) => {
            if (!isFolder) return;
            e.preventDefault();
            e.stopPropagation();
            if (dragOverPath !== node.path) setDragOverPath(node.path);
          }}
          onDragLeave={() => {
            if (dragOverPath === node.path) setDragOverPath(null);
          }}
          onDrop={(e) => isFolder && handleDropOnFolder(e, node.path)}
          style={{ paddingLeft: `${depth * 12 + 6}px` }}
          className={`group flex items-center justify-between gap-1 pr-1.5 py-1.5 rounded-md text-xs transition-colors ${
            isDragTarget
              ? 'ring-1 ring-blue-600 bg-blue-50 dark:bg-blue-950/40'
              : isSelected
                ? isFolder
                  ? 'bg-zinc-200/80 dark:bg-zinc-800 text-zinc-950 dark:text-zinc-50 font-semibold'
                  : 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold'
                : 'hover:bg-zinc-100 dark:hover:bg-zinc-900 text-zinc-700 dark:text-zinc-300'
          }`}
        >
          <button
            type="button"
            onClick={() => {
              if (isFolder) {
                toggleFolder(node.path);
              } else {
                onOpenFile(node.path);
              }
            }}
            className="flex-1 flex items-center gap-1.5 text-left min-w-0"
          >
            {isFolder ? (
              <>
                {isOpen ? (
                  <ChevronDown className="w-3 h-3 shrink-0 opacity-70" />
                ) : (
                  <ChevronRight className="w-3 h-3 shrink-0 opacity-70" />
                )}
                {isOpen ? (
                  <FolderOpen className="w-3.5 h-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
                ) : (
                  <Folder className="w-3.5 h-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
                )}
              </>
            ) : (
              <>
                <span className="w-3 shrink-0" />
                <FileCode2 className="w-3.5 h-3.5 shrink-0 opacity-75" />
              </>
            )}
            <span className="truncate font-mono text-[11px]">{node.name}</span>
          </button>

          {entry && (
            <div className="hidden group-hover:flex items-center gap-0.5 shrink-0">
              {isFolder && (
                <>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onNewFile(node.path);
                    }}
                    title={`New file in ${node.path}`}
                    aria-label={`New file in ${node.path}`}
                    className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onNewFolder(node.path);
                    }}
                    title={`New subfolder in ${node.path}`}
                    aria-label={`New subfolder in ${node.path}`}
                    className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
                  >
                    <FolderPlus className="w-3 h-3" />
                  </button>
                </>
              )}
              {entry.type === 'file' && (
                <>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDownloadFile(entry);
                    }}
                    title="Download file"
                    aria-label={`Download ${entry.path}`}
                    className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
                  >
                    <Download className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onCopyFile(entry);
                    }}
                    title="Duplicate file"
                    aria-label={`Copy ${entry.path}`}
                    className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
                  >
                    <Copy className="w-3 h-3" />
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onRenameOrMove(entry);
                }}
                title="Rename or move"
                aria-label={`Rename ${entry.path}`}
                className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
              >
                <Pencil className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onDeleteEntry(entry);
                }}
                title="Delete"
                aria-label={`Delete ${entry.path}`}
                className="p-1 rounded text-red-500 hover:bg-red-500/10"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          )}
        </div>

        {isFolder && isOpen && node.children.length > 0 && (
          <div className="space-y-0.5">
            {node.children.map((child) => renderNode(child, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  const activeEntry = files.find((f) => f.path === activeFilePath);

  return (
    <div className="flex-1 flex flex-col min-h-0">
      {/* Search + Breadcrumb */}
      <div className="px-2.5 pb-2 space-y-1.5 border-b border-zinc-200 dark:border-zinc-800">
        <input
          type="search"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="Search files & folders…"
          aria-label="Search project files"
          className="w-full h-8 px-2.5 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-xs focus:outline-none focus:ring-1 focus:ring-blue-600"
        />

        <div
          onDragOver={(e) => {
            e.preventDefault();
            if (dragOverPath !== '') setDragOverPath('');
          }}
          onDragLeave={() => setDragOverPath(null)}
          onDrop={(e) => handleDropOnFolder(e, '')}
          className={`flex flex-wrap items-center gap-1 text-[10px] font-mono px-1.5 py-1 rounded ${
            dragOverPath === ''
              ? 'bg-blue-50 dark:bg-blue-950/40 ring-1 ring-blue-600'
              : 'bg-zinc-50 dark:bg-zinc-900/60 text-zinc-500'
          }`}
        >
          <button
            type="button"
            onClick={() => onSelectFolder('')}
            className={`hover:underline ${
              selectedFolder === '' ? 'font-bold text-zinc-950 dark:text-zinc-50' : ''
            }`}
          >
            root
          </button>
          {breadcrumbs.map((seg, i) => {
            const path = breadcrumbs.slice(0, i + 1).join('/');
            return (
              <React.Fragment key={path}>
                <span>/</span>
                <button
                  type="button"
                  onClick={() => onSelectFolder(path)}
                  className={`hover:underline truncate max-w-[90px] ${
                    selectedFolder === path ? 'font-bold text-zinc-950 dark:text-zinc-50' : ''
                  }`}
                >
                  {seg}
                </button>
              </React.Fragment>
            );
          })}
        </div>
      </div>

      {/* Tree or Search Results */}
      <div
        onDragOver={(e) => {
          if (e.target === e.currentTarget) {
            e.preventDefault();
            if (dragOverPath !== '') setDragOverPath('');
          }
        }}
        onDrop={(e) => {
          if (e.target === e.currentTarget) {
            handleDropOnFolder(e, '');
          }
        }}
        className="flex-1 overflow-y-auto p-1.5 space-y-0.5"
      >
        {searchMatches ? (
          searchMatches.length === 0 ? (
            <p className="p-3 text-[11px] text-zinc-500 text-center">
              No matching files or folders.
            </p>
          ) : (
            searchMatches.map((entry) => (
              <div
                key={entry.id}
                className={`group flex items-center justify-between gap-1 px-2 py-1.5 rounded-md text-xs ${
                  activeFilePath === entry.path
                    ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950'
                    : 'hover:bg-zinc-100 dark:hover:bg-zinc-900 text-zinc-700 dark:text-zinc-300'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    if (entry.type === 'folder') onSelectFolder(entry.path);
                    else onOpenFile(entry.path);
                  }}
                  className="flex-1 flex items-center gap-1.5 text-left min-w-0"
                >
                  {entry.type === 'folder' ? (
                    <Folder className="w-3.5 h-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
                  ) : (
                    <FileCode2 className="w-3.5 h-3.5 shrink-0 opacity-75" />
                  )}
                  <span className="truncate font-mono text-[11px]">
                    {entry.path}
                  </span>
                </button>
                <div className="hidden group-hover:flex items-center gap-0.5 shrink-0">
                  {entry.type === 'file' && (
                    <button
                      type="button"
                      onClick={() => onDownloadFile(entry)}
                      aria-label={`Download ${entry.path}`}
                      className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
                    >
                      <Download className="w-3 h-3" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onRenameOrMove(entry)}
                    aria-label={`Rename ${entry.path}`}
                    className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
                  >
                    <Pencil className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteEntry(entry)}
                    aria-label={`Delete ${entry.path}`}
                    className="p-1 rounded text-red-500 hover:bg-red-500/10"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>
            ))
          )
        ) : treeNodes.length === 0 ? (
          <p className="p-3 text-[11px] text-zinc-500 text-center">
            No files in this project yet.
          </p>
        ) : (
          treeNodes.map((node) => renderNode(node, 0))
        )}
      </div>

      {/* Selected File Metadata Footer */}
      {activeEntry && (
        <div className="px-2.5 py-2 border-t border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/50 text-[10px] font-mono text-zinc-500 space-y-0.5">
          <p className="truncate font-semibold text-zinc-700 dark:text-zinc-300">
            {activeEntry.path}
          </p>
          <p className="tabular-nums truncate">
            {activeEntry.mimeType} · {formatBytes(activeEntry.originalSize)}
          </p>
          <p className="tabular-nums truncate">
            Updated {new Date(activeEntry.updatedAt).toLocaleString()}
          </p>
        </div>
      )}
    </div>
  );
}
