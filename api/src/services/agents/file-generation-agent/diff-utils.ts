/**
 * Diff and Patch Utilities
 *
 * Utilities for generating diffs and applying patches to files.
 */

import { z } from 'zod';
import { logger } from '../../../lib/logger';

const log = logger.child({ scope: 'diff-utils' });

/**
 * Tool schema for reading files
 */
export const readFileToolSchema = z.object({
  path: z.string().describe('The file path to read'),
});

/**
 * Tool schema for generating diff
 */
export const generateDiffToolSchema = z.object({
  filePath: z.string().describe('The file path being modified'),
  oldContent: z.string().describe('The original file content'),
  newContent: z.string().describe('The new file content after changes'),
  description: z.string().describe('Brief description of what changed'),
});

/**
 * Diff operation types
 */
export interface DiffLine {
  type: 'add' | 'remove' | 'context';
  content: string;
  lineNumber?: number;
}

export interface DiffHunk {
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  lines: DiffLine[];
}

export interface FileDiff {
  path: string;
  hunks: DiffHunk[];
  description?: string;
}

/**
 * Generate a unified diff between old and new content
 *
 * This creates a simple line-by-line diff similar to git diff format
 */
export function generateUnifiedDiff(
  filePath: string,
  oldContent: string,
  newContent: string,
  description?: string
): FileDiff {
  const oldLines = oldContent.split('\n');
  const newLines = newContent.split('\n');

  const hunks: DiffHunk[] = [];
  const changes: Array<{ type: 'add' | 'remove' | 'equal'; oldIndex: number; newIndex: number; content: string }> = [];

  // Simple diff algorithm (can be improved with Myers diff or similar)
  const maxLen = Math.max(oldLines.length, newLines.length);
  let oldIndex = 0;
  let newIndex = 0;

  while (oldIndex < oldLines.length || newIndex < newLines.length) {
    const oldLine = oldLines[oldIndex];
    const newLine = newLines[newIndex];

    if (oldIndex >= oldLines.length) {
      // Only new lines remaining
      changes.push({ type: 'add', oldIndex, newIndex, content: newLine });
      newIndex++;
    } else if (newIndex >= newLines.length) {
      // Only old lines remaining
      changes.push({ type: 'remove', oldIndex, newIndex, content: oldLine });
      oldIndex++;
    } else if (oldLine === newLine) {
      // Lines are equal
      changes.push({ type: 'equal', oldIndex, newIndex, content: oldLine });
      oldIndex++;
      newIndex++;
    } else {
      // Lines differ - check if it's a modification or insertion/deletion
      // Look ahead to see if the next lines match
      const nextOldLine = oldLines[oldIndex + 1];
      const nextNewLine = newLines[newIndex + 1];

      if (nextOldLine === newLine) {
        // Old line was removed
        changes.push({ type: 'remove', oldIndex, newIndex, content: oldLine });
        oldIndex++;
      } else if (nextNewLine === oldLine) {
        // New line was added
        changes.push({ type: 'add', oldIndex, newIndex, content: newLine });
        newIndex++;
      } else {
        // Both lines changed - treat as remove + add
        changes.push({ type: 'remove', oldIndex, newIndex, content: oldLine });
        changes.push({ type: 'add', oldIndex: oldIndex + 1, newIndex, content: newLine });
        oldIndex++;
        newIndex++;
      }
    }
  }

  // Group changes into hunks (with context lines)
  const CONTEXT_LINES = 3;
  let currentHunk: DiffHunk | null = null;

  for (let i = 0; i < changes.length; i++) {
    const change = changes[i];

    if (change.type === 'equal') {
      if (currentHunk) {
        // Add context line to current hunk
        currentHunk.lines.push({
          type: 'context',
          content: change.content,
          lineNumber: change.oldIndex + 1,
        });
        currentHunk.oldLines++;
        currentHunk.newLines++;

        // Check if we should close this hunk (if next N lines are all equal)
        let equalCount = 1;
        for (let j = i + 1; j < Math.min(i + CONTEXT_LINES * 2 + 1, changes.length); j++) {
          if (changes[j].type === 'equal') equalCount++;
          else break;
        }

        if (equalCount > CONTEXT_LINES * 2) {
          // Close current hunk
          hunks.push(currentHunk);
          currentHunk = null;
          // Skip the extra context lines
          i += CONTEXT_LINES - 1;
        }
      }
      // Skip equal lines when no hunk is active
    } else {
      // Start new hunk if needed
      if (!currentHunk) {
        // Add context lines before the change
        const contextStart = Math.max(0, i - CONTEXT_LINES);
        const contextLines: DiffLine[] = [];

        for (let j = contextStart; j < i; j++) {
          if (changes[j].type === 'equal') {
            contextLines.push({
              type: 'context',
              content: changes[j].content,
              lineNumber: changes[j].oldIndex + 1,
            });
          }
        }

        currentHunk = {
          oldStart: changes[contextStart].oldIndex + 1,
          oldLines: contextLines.length,
          newStart: changes[contextStart].newIndex + 1,
          newLines: contextLines.length,
          lines: contextLines,
        };
      }

      // Add the change
      if (change.type === 'remove') {
        currentHunk.lines.push({
          type: 'remove',
          content: change.content,
          lineNumber: change.oldIndex + 1,
        });
        currentHunk.oldLines++;
      } else if (change.type === 'add') {
        currentHunk.lines.push({
          type: 'add',
          content: change.content,
        });
        currentHunk.newLines++;
      }
    }
  }

  // Close final hunk if still open
  if (currentHunk) {
    hunks.push(currentHunk);
  }

  return {
    path: filePath,
    hunks,
    description,
  };
}

/**
 * Apply a diff to existing content
 *
 * Returns the new content after applying the diff, or null if patch fails
 */
export function applyDiff(originalContent: string, diff: FileDiff): string | null {
  const lines = originalContent.split('\n');

  for (const hunk of diff.hunks) {
    // Verify hunk can be applied (simple check)
    const startLine = hunk.oldStart - 1;
    if (startLine < 0 || startLine > lines.length) {
      log.error({ hunkStart: hunk.oldStart }, 'Hunk starts at invalid line');
      return null;
    }

    // Apply hunk
    let currentLineIndex = startLine;
    const newLines: string[] = [];

    for (const diffLine of hunk.lines) {
      if (diffLine.type === 'context' || diffLine.type === 'remove') {
        // Verify line matches (for context and remove)
        if (currentLineIndex < lines.length && lines[currentLineIndex] === diffLine.content) {
          if (diffLine.type === 'context') {
            newLines.push(diffLine.content);
          }
          // For 'remove', we skip adding the line
          currentLineIndex++;
        } else {
          log.error({
            line: currentLineIndex + 1,
            expected: diffLine.content,
            found: lines[currentLineIndex] || '(end of file)',
          }, 'Line mismatch during diff application');
          return null;
        }
      } else if (diffLine.type === 'add') {
        newLines.push(diffLine.content);
      }
    }

    // Replace lines
    lines.splice(startLine, currentLineIndex - startLine, ...newLines);
  }

  return lines.join('\n');
}

/**
 * Format diff for display (similar to git diff)
 */
export function formatDiff(diff: FileDiff): string {
  let output = `--- a/${diff.path}\n`;
  output += `+++ b/${diff.path}\n`;

  if (diff.description) {
    output += `# ${diff.description}\n`;
  }

  for (const hunk of diff.hunks) {
    output += `@@ -${hunk.oldStart},${hunk.oldLines} +${hunk.newStart},${hunk.newLines} @@\n`;

    for (const line of hunk.lines) {
      if (line.type === 'context') {
        output += ` ${line.content}\n`;
      } else if (line.type === 'remove') {
        output += `-${line.content}\n`;
      } else if (line.type === 'add') {
        output += `+${line.content}\n`;
      }
    }
  }

  return output;
}

/**
 * Parse a unified diff format back to FileDiff
 * (for future use if needed)
 */
export function parseDiff(diffText: string): FileDiff | null {
  const lines = diffText.split('\n');
  const hunks: DiffHunk[] = [];

  let currentHunk: DiffHunk | null = null;
  let filePath = '';
  let description: string | undefined;

  for (const line of lines) {
    if (line.startsWith('--- a/')) {
      filePath = line.substring(6);
    } else if (line.startsWith('+++ b/')) {
      // Verify same file
      const newPath = line.substring(6);
      if (newPath !== filePath) {
        log.error('File path mismatch in diff');
        return null;
      }
    } else if (line.startsWith('# ')) {
      description = line.substring(2);
    } else if (line.startsWith('@@')) {
      // Parse hunk header: @@ -oldStart,oldLines +newStart,newLines @@
      const match = line.match(/^@@ -(\d+),(\d+) \+(\d+),(\d+) @@/);
      if (match) {
        if (currentHunk) {
          hunks.push(currentHunk);
        }
        currentHunk = {
          oldStart: parseInt(match[1], 10),
          oldLines: parseInt(match[2], 10),
          newStart: parseInt(match[3], 10),
          newLines: parseInt(match[4], 10),
          lines: [],
        };
      }
    } else if (currentHunk) {
      if (line.startsWith(' ')) {
        currentHunk.lines.push({ type: 'context', content: line.substring(1) });
      } else if (line.startsWith('-')) {
        currentHunk.lines.push({ type: 'remove', content: line.substring(1) });
      } else if (line.startsWith('+')) {
        currentHunk.lines.push({ type: 'add', content: line.substring(1) });
      }
    }
  }

  if (currentHunk) {
    hunks.push(currentHunk);
  }

  if (!filePath || hunks.length === 0) {
    return null;
  }

  return { path: filePath, hunks, description };
}
