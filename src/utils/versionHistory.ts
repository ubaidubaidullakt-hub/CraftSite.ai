import type { ProjectVersion } from '../types/craftsite';

/**
 * Computes IDs of older automatic AI checkpoints (`trigger === 'ai_checkpoint'`)
 * that exceed the rolling `maxAuto` retention cap (default 3).
 *
 * Manual saves (`manual`), pre-restore backups (`restore`), and destructive backups
 * (`destructive_backup`) are NEVER included for automatic pruning.
 */
export function computeAutoCheckpointPruneIds(
  versions: ProjectVersion[],
  maxAuto = 3
): string[] {
  const autoVersions = versions
    .filter((v) => v.trigger === 'ai_checkpoint')
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

  if (autoVersions.length <= Math.max(0, maxAuto)) {
    return [];
  }

  return autoVersions.slice(Math.max(0, maxAuto)).map((v) => v.id);
}
