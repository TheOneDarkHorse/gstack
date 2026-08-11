import * as fs from 'fs';
import * as path from 'path';

export function resolveTestBash(env: NodeJS.ProcessEnv = process.env): string {
  const configured = (env.GSTACK_TEST_BASH ?? env.GSTACK_BASH_BIN ?? env.BASH_BIN)?.trim();
  if (configured) {
    const value = configured.replace(/^"(.*)"$/, '$1');
    const resolved = path.isAbsolute(value) ? value : Bun.which(value, { PATH: env.PATH ?? env.Path ?? '' });
    if (resolved) return resolved;
  }

  if (process.platform === 'win32') {
    const standardGitBash = 'C:\\Program Files\\Git\\usr\\bin\\bash.exe';
    if (fs.existsSync(standardGitBash)) return standardGitBash;
    const legacyGitBash = 'C:\\Program Files\\Git\\bin\\bash.exe';
    if (fs.existsSync(legacyGitBash)) return legacyGitBash;

    const pathValue = env.PATH ?? env.Path ?? '';
    for (const directory of pathValue.split(path.delimiter)) {
      const candidate = path.join(directory, 'bash.exe');
      if (!candidate.toLowerCase().includes('\\windows\\system32\\') && fs.existsSync(candidate)) {
        return candidate;
      }
    }
  }

  const onPath = Bun.which('bash', { PATH: env.PATH ?? env.Path ?? '' });
  if (onPath) return onPath;
  throw new Error('Bash not found; set GSTACK_TEST_BASH, GSTACK_BASH_BIN, or BASH_BIN');
}
