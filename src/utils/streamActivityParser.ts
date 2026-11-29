import type { FileOperationType } from '../types/craftsite';

export type LiveStepStatus = 'in_progress' | 'checking' | 'completed' | 'error';

export interface LiveBuildStep {
  id: string;
  op: FileOperationType | 'plan_manifest';
  actionLabel: string;
  path?: string;
  targetPath?: string;
  status: LiveStepStatus;
  detail?: string;
}

export type StreamBuildPhase =
  | 'thinking'
  | 'planning'
  | 'writing'
  | 'checking'
  | 'completed';

export interface StreamingBuildActivity {
  phase: StreamBuildPhase;
  cleanNarrative: string;
  steps: LiveBuildStep[];
  activeStepLabel?: string;
}

function getActionLabel(op: string, status: LiveStepStatus): string {
  switch (op) {
    case 'create_folder':
      return status === 'completed' ? 'Created folder' : 'Creating folder';
    case 'create_file':
      return status === 'completed' ? 'Created file' : 'Creating file';
    case 'write_file':
      return status === 'completed'
        ? 'Written file'
        : status === 'checking'
          ? 'Checking file'
          : 'Writing file';
    case 'replace_file':
      return status === 'completed' ? 'Patched file' : 'Checking & patching';
    case 'append_file':
      return status === 'completed' ? 'Appended file' : 'Appending to file';
    case 'rename_file':
      return status === 'completed' ? 'Renamed file' : 'Renaming file';
    case 'move_file':
      return status === 'completed' ? 'Moved file' : 'Moving file';
    case 'delete_file':
      return status === 'completed' ? 'Deleted file' : 'Deleting file';
    case 'delete_folder':
      return status === 'completed' ? 'Deleted folder' : 'Deleting folder';
    case 'complete_generation':
      return 'Verifying build';
    case 'plan_manifest':
      return status === 'completed' ? 'Planned file manifest' : 'Planning file manifest';
    default:
      return status === 'completed' ? 'Updated' : 'Processing';
  }
}

function formatByteEstimate(chars: number): string {
  if (chars <= 0) return '';
  if (chars < 1024) return `${chars} chars`;
  return `${(chars / 1024).toFixed(1)} KB`;
}

/**
 * Extracts completed JSON objects inside an array-like stream buffer AND inspects
 * any trailing unclosed `{...` object so UI can display which file/folder is currently
 * being written or checked mid-stream before the response finishes.
 */
function scanStreamingJsonObjects(rawInner: string): {
  completed: Array<Record<string, unknown>>;
  activePartial?: { op?: string; path?: string; newPath?: string; contentChars?: number };
} {
  const completed: Array<Record<string, unknown>> = [];
  let inString = false;
  let escape = false;
  let depth = 0;
  let objStart = -1;

  for (let i = 0; i < rawInner.length; i += 1) {
    const ch = rawInner[i];
    if (escape) {
      escape = false;
      continue;
    }
    if (inString) {
      if (ch === '\\') {
        escape = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '{') {
      if (depth === 0) {
        objStart = i;
      }
      depth += 1;
    } else if (ch === '}') {
      if (depth > 0) {
        depth -= 1;
        if (depth === 0 && objStart !== -1) {
          const slice = rawInner.slice(objStart, i + 1);
          try {
            const parsed = JSON.parse(slice) as Record<string, unknown>;
            if (parsed && typeof parsed === 'object') {
              completed.push(parsed);
            }
          } catch {
            // Skip malformed partial object
          }
          objStart = -1;
        }
      }
    }
  }

  let activePartial:
    | { op?: string; path?: string; newPath?: string; contentChars?: number }
    | undefined;
  if (depth > 0 && objStart !== -1) {
    const tail = rawInner.slice(objStart);
    const opMatch = tail.match(/"op"\s*:\s*"([^"]+)"/);
    const pathMatch = tail.match(/"path"\s*:\s*"([^"]+)"/);
    const newPathMatch = tail.match(/"newPath"\s*:\s*"([^"]+)"/);
    const contentIdx = tail.search(/"content"\s*:\s*"/);
    const contentChars = contentIdx !== -1 ? Math.max(0, tail.length - contentIdx - 12) : 0;
    if (opMatch || pathMatch) {
      activePartial = {
        op: opMatch?.[1],
        path: pathMatch?.[1],
        newPath: newPathMatch?.[1],
        contentChars,
      };
    }
  }

  return { completed, activePartial };
}

/**
 * Strips raw XML/JSON operation tags (including trailing unclosed tags mid-stream)
 * so chat feeds show clean prose alongside structured Google AI Studio-style build cards.
 */
export function stripRawBuildTags(rawText: string): string {
  let clean = rawText
    .replace(/<craftsite_ops>[\s\S]*?<\/craftsite_ops>/gi, '')
    .replace(/<craftsite_suggestions>[\s\S]*?<\/craftsite_suggestions>/gi, '')
    .replace(/<craftsite_clarifications>[\s\S]*?<\/craftsite_clarifications>/gi, '')
    .replace(/<craftsite_manifest>[\s\S]*?<\/craftsite_manifest>/gi, '')
    .replace(/<craftsite_file\s+path=["'][^"']+["'][^>]*>[\s\S]*?<\/craftsite_file>/gi, '');

  // Also trim any currently open/unclosed trailing build tag during live streaming
  const openTagIdx = clean.search(
    /<craftsite_(?:ops|suggestions|clarifications|manifest|file)\b/i
  );
  if (openTagIdx !== -1) {
    clean = clean.slice(0, openTagIdx);
  }
  return clean.trim();
}

export function extractCompletedStreamingFiles(
  rawAccumulatedText: string
): Array<{ path: string; content: string }> {
  const byPath = new Map<string, string>();

  // 1. Completed JSON objects inside <craftsite_ops>
  const opsStartMatch = rawAccumulatedText.match(/<craftsite_ops>/i);
  if (opsStartMatch && opsStartMatch.index !== undefined) {
    const afterStart = rawAccumulatedText.slice(
      opsStartMatch.index + opsStartMatch[0].length
    );
    const opsEndIdx = afterStart.search(/<\/craftsite_ops>/i);
    const opsInner = (opsEndIdx !== -1 ? afterStart.slice(0, opsEndIdx) : afterStart)
      .replace(/```(?:json)?/gi, '')
      .trim();

    const { completed } = scanStreamingJsonObjects(opsInner);
    for (const item of completed) {
      const op = String(item.op || '');
      const path = typeof item.path === 'string' ? item.path.trim().replace(/^\/+/, '') : '';
      const content = typeof item.content === 'string' ? item.content : undefined;
      if ((op === 'create_file' || op === 'write_file') && path && content !== undefined) {
        byPath.set(path, content);
      }
    }
  }

  // 2. Closed <craftsite_file path="...">...</craftsite_file> blocks
  const closedFiles = [
    ...rawAccumulatedText.matchAll(
      /<craftsite_file\s+path=["']([^"']+)["'][^>]*>([\s\S]*?)<\/craftsite_file>/gi
    ),
  ];
  for (const m of closedFiles) {
    const path = m[1].trim().replace(/^\/+/, '');
    if (path) {
      byPath.set(path, m[2].replace(/^\n+|\n+$/g, ''));
    }
  }

  return Array.from(byPath.entries()).map(([path, content]) => ({ path, content }));
}

export function parseStreamingBuildActivity(
  rawAccumulatedText: string,
  externalMeta?: {
    phase?: 'connecting' | 'thinking' | 'streaming' | 'saving';
    thoughtChars?: number;
  }
): StreamingBuildActivity {
  const cleanNarrative = stripRawBuildTags(rawAccumulatedText);
  const steps: LiveBuildStep[] = [];
  let hasClosedOpsTag = false;

  // 1. Inspect <craftsite_ops> (closed or still streaming)
  const opsStartMatch = rawAccumulatedText.match(/<craftsite_ops>/i);
  if (opsStartMatch && opsStartMatch.index !== undefined) {
    const afterStart = rawAccumulatedText.slice(
      opsStartMatch.index + opsStartMatch[0].length
    );
    const opsEndIdx = afterStart.search(/<\/craftsite_ops>/i);
    hasClosedOpsTag = opsEndIdx !== -1;
    const opsInner = (hasClosedOpsTag ? afterStart.slice(0, opsEndIdx) : afterStart)
      .replace(/```(?:json)?/gi, '')
      .trim();

    const { completed, activePartial } = scanStreamingJsonObjects(opsInner);

    completed.forEach((item, idx) => {
      const op = String(item.op || 'write_file') as FileOperationType;
      const path = typeof item.path === 'string' ? item.path : undefined;
      const newPath = typeof item.newPath === 'string' ? item.newPath : undefined;
      const summary = typeof item.summary === 'string' ? item.summary : undefined;
      const contentLen =
        typeof item.content === 'string' ? item.content.length : 0;

      const status: LiveStepStatus =
        op === 'complete_generation' ? 'checking' : 'checking';

      steps.push({
        id: `op-${idx}-${op}-${path || 'gen'}`,
        op,
        actionLabel: getActionLabel(op, status),
        path,
        targetPath: newPath,
        status,
        detail:
          summary ||
          (contentLen > 0 ? formatByteEstimate(contentLen) : undefined),
      });
    });

    if (activePartial) {
      const op = (activePartial.op || 'write_file') as FileOperationType;
      steps.push({
        id: `op-active-${op}-${activePartial.path || 'pending'}`,
        op,
        actionLabel: getActionLabel(op, 'in_progress'),
        path: activePartial.path,
        targetPath: activePartial.newPath,
        status: 'in_progress',
        detail: activePartial.contentChars
          ? `${formatByteEstimate(activePartial.contentChars)} streamed`
          : undefined,
      });
    }
  }

  // 2. Also inspect <craftsite_file path="..."> tags (closed or currently streaming)
  const closedFiles = [
    ...rawAccumulatedText.matchAll(
      /<craftsite_file\s+path=["']([^"']+)["'][^>]*>([\s\S]*?)<\/craftsite_file>/gi
    ),
  ];
  closedFiles.forEach((m, idx) => {
    steps.push({
      id: `file-closed-${idx}-${m[1]}`,
      op: 'write_file',
      actionLabel: getActionLabel('write_file', 'checking'),
      path: m[1].trim(),
      status: 'checking',
      detail: formatByteEstimate(m[2].trim().length),
    });
  });

  const lastOpenFile = rawAccumulatedText.match(
    /<craftsite_file\s+path=["']([^"']+)["'][^>]*>(?![\s\S]*<\/craftsite_file>)([\s\S]*)$/i
  );
  if (lastOpenFile) {
    steps.push({
      id: `file-active-${lastOpenFile[1]}`,
      op: 'write_file',
      actionLabel: getActionLabel('write_file', 'in_progress'),
      path: lastOpenFile[1].trim(),
      status: 'in_progress',
      detail: `${formatByteEstimate(lastOpenFile[2].length)} streamed`,
    });
  }

  // 3. Determine current phase & active headline
  let phase: StreamBuildPhase = 'thinking';
  let activeStepLabel: string | undefined;

  const active = steps.find((s) => s.status === 'in_progress');
  if (active) {
    phase = 'writing';
    activeStepLabel = active.path
      ? `${active.actionLabel}: ${active.path}`
      : active.actionLabel;
  } else if (hasClosedOpsTag || steps.length > 0) {
    phase = 'checking';
    activeStepLabel = 'Checking file operations and saving workspace…';
  } else if (cleanNarrative.length > 0) {
    phase = 'planning';
    activeStepLabel = 'Planning architecture & generating code…';
  } else {
    phase = 'thinking';
    const thoughts = externalMeta?.thoughtChars || 0;
    if (externalMeta?.phase === 'thinking' && thoughts > 0) {
      activeStepLabel = `Thinking… (${formatByteEstimate(thoughts)} reasoned)`;
    } else if (externalMeta?.phase === 'connecting') {
      activeStepLabel = 'Connecting to AI model…';
    } else {
      activeStepLabel = 'Thinking…';
    }
  }

  return {
    phase,
    cleanNarrative,
    steps,
    activeStepLabel,
  };
}

export function buildCompletedStepsFromOperations(
  operations: Array<{
    op: FileOperationType;
    path?: string;
    newPath?: string;
    content?: string;
    summary?: string;
  }>,
  errors: string[] = []
): LiveBuildStep[] {
  return operations.map((item, idx) => {
    const failed =
      Boolean(item.path) &&
      errors.some((err) => err.toLowerCase().includes(item.path!.toLowerCase()));
    const status: LiveStepStatus = failed ? 'error' : 'completed';
    const contentLen = typeof item.content === 'string' ? item.content.length : 0;
    return {
      id: `done-${idx}-${item.op}-${item.path || 'gen'}`,
      op: item.op,
      actionLabel: getActionLabel(item.op, status),
      path: item.path,
      targetPath: item.newPath,
      status,
      detail:
        item.summary ||
        (contentLen > 0 ? formatByteEstimate(contentLen) : undefined),
    };
  });
}

