import * as fs from 'fs';
import * as path from 'path';

export function resolveBashBinary(env: NodeJS.ProcessEnv = process.env): string | null {
  const pathValue = env.PATH ?? env.Path ?? '';
  const override = (env.GSTACK_BASH_BIN ?? env.BASH_BIN)?.trim();
  if (override) {
    const value = override.replace(/^"(.*)"$/, '$1');
    return path.isAbsolute(value) ? value : (Bun.which(value, { PATH: pathValue }) ?? null);
  }

  if (process.platform === 'win32') {
    // Git's bin/bash.exe launcher detaches its usr/bin/bash.exe child. Run
    // the real shell directly so hook callers can wait for completion.
    const standardGitBash = 'C:\\Program Files\\Git\\usr\\bin\\bash.exe';
    if (fs.existsSync(standardGitBash)) return standardGitBash;
    const legacyGitBash = 'C:\\Program Files\\Git\\bin\\bash.exe';
    if (fs.existsSync(legacyGitBash)) return legacyGitBash;

    for (const directory of pathValue.split(path.delimiter)) {
      const candidate = path.join(directory, 'bash.exe');
      if (!candidate.toLowerCase().includes('\\windows\\system32\\') && fs.existsSync(candidate)) {
        return candidate;
      }
    }
    return null;
  }

  return Bun.which('bash', { PATH: pathValue }) ?? null;
}

export function buildShellScriptCommand(
  script: string,
  args: string[],
  env: NodeJS.ProcessEnv = process.env,
): { cmd: string; args: string[] } | null {
  if (process.platform !== 'win32') return { cmd: script, args };
  const bash = resolveBashBinary(env);
  if (!bash) return null;
  return { cmd: bash, args: [script.replaceAll('\\', '/'), ...args] };
}
