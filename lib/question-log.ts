import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { spawnSync } from 'child_process';

function stateRoot(): string {
  return process.env.GSTACK_STATE_ROOT || process.env.GSTACK_HOME || path.join(os.homedir(), '.gstack');
}

function projectSlug(cwd: string | undefined): string {
  const fallback = path.basename(cwd || 'unknown').replace(/[^a-zA-Z0-9._-]/g, '') || 'unknown';
  if (!cwd || !fs.existsSync(cwd)) return fallback;
  try {
    const remote = spawnSync('git', ['remote', 'get-url', 'origin'], {
      cwd,
      encoding: 'utf-8',
      timeout: 1_000,
      windowsHide: true,
    }).stdout?.trim();
    const match = remote?.match(/[:/]([^/:]+)\/([^/]+?)(?:\.git)?$/);
    if (match) return `${match[1]}-${match[2]}`.replace(/[^a-zA-Z0-9._-]/g, '') || fallback;
  } catch {
    // A log failure must never block a Claude hook.
  }
  return fallback;
}

/**
 * Windows hook fallback for the Bash question logger. Hook payloads are
 * constructed internally and logging is best-effort, so this deliberately
 * avoids a shell child that can outlive the hook and lock its working folder.
 */
export function appendHookQuestionLog(payload: Record<string, unknown>, cwd?: string): void {
  try {
    const dir = path.join(stateRoot(), 'projects', projectSlug(cwd));
    fs.mkdirSync(dir, { recursive: true });
    const logFile = path.join(dir, 'question-log.jsonl');
    const source = typeof payload.source === 'string' ? payload.source : undefined;
    const toolUseId = typeof payload.tool_use_id === 'string' ? payload.tool_use_id : undefined;
    if (source && toolUseId && fs.existsSync(logFile)) {
      const recent = fs.readFileSync(logFile, 'utf-8').trim().split('\n').slice(-100);
      if (recent.some((line) => {
        try {
          const entry = JSON.parse(line);
          return entry.source === source && entry.tool_use_id === toolUseId;
        } catch {
          return false;
        }
      })) return;
    }
    fs.appendFileSync(
      logFile,
      `${JSON.stringify({ ...payload, ts: new Date().toISOString() })}\n`,
    );
  } catch {
    // A log failure must never block a Claude hook.
  }
}
