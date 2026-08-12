import { describe, test, expect } from 'bun:test';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { spawnSync } from 'child_process';
import {
  isFreeTestFile,
  collectFreeTestFiles,
  detectWindowsFragility,
  curateWindowsSafe,
  stableHash,
  assignFilesToShards,
  normalizeRelativePath,
  classifyShardResult,
  formatShardFailure,
  formatSelectedShardManifest,
} from '../scripts/test-free-shards';

const ROOT = path.resolve(import.meta.dir, '..');

describe('test-free-shards: enumeration', () => {
  test('isFreeTestFile rejects non-test files', () => {
    expect(isFreeTestFile('test/foo.ts')).toBe(false);
    expect(isFreeTestFile('test/foo.test.ts')).toBe(true);
    expect(isFreeTestFile('test/foo.test.tsx')).toBe(true);
    expect(isFreeTestFile('test/foo.test.mjs')).toBe(true);
  });

  test('isFreeTestFile rejects paid eval tests', () => {
    expect(isFreeTestFile('test/skill-e2e-foo.test.ts')).toBe(false);
    expect(isFreeTestFile('test/skill-llm-eval.test.ts')).toBe(false);
    expect(isFreeTestFile('test/codex-e2e.test.ts')).toBe(false);
    expect(isFreeTestFile('test/gemini-e2e.test.ts')).toBe(false);
  });

  test('collectFreeTestFiles returns sorted, deduped, only-free list', () => {
    const files = collectFreeTestFiles(ROOT);
    expect(files.length).toBeGreaterThan(10);
    expect(files).toEqual([...files].sort());
    expect(new Set(files).size).toBe(files.length);
    for (const f of files) {
      expect(isFreeTestFile(f)).toBe(true);
    }
  });

  test('normalizeRelativePath converts Windows backslashes to forward slashes', () => {
    expect(normalizeRelativePath('test\\foo\\bar.test.ts')).toBe('test/foo/bar.test.ts');
    expect(normalizeRelativePath('test/foo/bar.test.ts')).toBe('test/foo/bar.test.ts');
  });
});

describe('test-free-shards: Windows curation', () => {
  function withTempFile(content: string, fn: (filePath: string) => void): void {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'curation-test-'));
    const file = path.join(dir, 'sample.test.ts');
    fs.writeFileSync(file, content);
    try {
      fn(file);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  test('detects /bin/bash hardcode', () => {
    withTempFile(`spawn('/bin/bash', ['-c', 'echo hi']);`, (f) => {
      expect(detectWindowsFragility(f)?.reason).toBe('hardcoded /bin/sh or /bin/bash');
    });
  });

  test('detects spawn("sh", ...)', () => {
    withTempFile(`spawnSync('sh', ['-c', 'command -v claude']);`, (f) => {
      expect(detectWindowsFragility(f)?.reason).toBe('spawn("sh", ...)');
    });
  });

  test('detects direct bash and POSIX ln subprocesses', () => {
    withTempFile(`Bun.spawnSync({ cmd: ['bash', 'migration.sh'] });`, (f) => {
      expect(detectWindowsFragility(f)?.reason).toContain('bash directly');
    });
    withTempFile(`spawnSync('ln', ['-snf', source, dest]);`, (f) => {
      expect(detectWindowsFragility(f)?.reason).toContain('POSIX ln');
    });
  });

  test('detects raw /tmp/ paths', () => {
    withTempFile(`const TMPERR = '/tmp/codex-err.txt';`, (f) => {
      expect(detectWindowsFragility(f)?.reason).toBe('raw /tmp/ path (use os.tmpdir())');
    });
  });

  test('detects which claude shell command', () => {
    withTempFile(`execSync('which claude').trim();`, (f) => {
      expect(detectWindowsFragility(f)?.reason).toBe('which claude (use Bun.which)');
    });
  });

  test('Windows-safe code passes the filter', () => {
    withTempFile(`import { spawn } from 'child_process'; spawn(claude.command, args);`, (f) => {
      expect(detectWindowsFragility(f)).toBeNull();
    });
  });

  test('curateWindowsSafe partitions files into safe + excluded', () => {
    const files = collectFreeTestFiles(ROOT);
    const result = curateWindowsSafe(files, ROOT);
    expect(result.safe.length + result.excluded.length).toBe(files.length);
    // Sanity: at least one excluded entry, since we know test/ship-version-sync.test.ts uses /bin/bash
    expect(result.excluded.length).toBeGreaterThan(0);
    // Every excluded entry has a non-empty reason
    for (const { reason } of result.excluded) {
      expect(reason.length).toBeGreaterThan(0);
    }
  });
});

describe('test-free-shards: sharding', () => {
  test('stableHash is deterministic', () => {
    expect(stableHash('foo.test.ts')).toBe(stableHash('foo.test.ts'));
    expect(stableHash('foo.test.ts')).not.toBe(stableHash('bar.test.ts'));
  });

  test('assignFilesToShards distributes files into N non-empty shards', () => {
    const files = ['a.test.ts', 'b.test.ts', 'c.test.ts', 'd.test.ts', 'e.test.ts'];
    const shards = assignFilesToShards(files, 3);
    const flattened = shards.flat();
    expect(flattened.sort()).toEqual([...files].sort());
    expect(shards.every((s) => s.length > 0)).toBe(true);
  });

  test('assignFilesToShards rejects invalid shard counts', () => {
    expect(() => assignFilesToShards(['a.test.ts'], 0)).toThrow();
    expect(() => assignFilesToShards(['a.test.ts'], -1)).toThrow();
  });

  test('shards are stable across runs (same files always land in same shard)', () => {
    const files = ['x.test.ts', 'y.test.ts', 'z.test.ts'];
    const a = assignFilesToShards(files, 5);
    const b = assignFilesToShards(files, 5);
    expect(a).toEqual(b);
  });

  test('classifies ordinary test exits separately from Windows native crashes', () => {
    expect(classifyShardResult({ status: 1, signal: null, error: undefined }).kind).toBe('test-failure');
    expect(classifyShardResult({ status: -1073741795, signal: null, error: undefined })).toMatchObject({
      kind: 'native-crash',
      status: -1073741795,
      unsignedStatus: 0xc000001d,
    });
    expect(classifyShardResult({ status: 0xc000001d, signal: null, error: undefined })).toMatchObject({
      kind: 'native-crash',
      status: 0xc000001d,
      unsignedStatus: 0xc000001d,
    });
    expect(classifyShardResult({ status: -2147483645, signal: null, error: undefined })).toMatchObject({
      kind: 'native-crash',
      unsignedStatus: 0x80000003,
    });
    expect(classifyShardResult({ status: 0x80000003, signal: null, error: undefined })).toMatchObject({
      kind: 'native-crash',
      unsignedStatus: 0x80000003,
    });
  });

  test('classifies signals and spawn errors without collapsing them to exit 1', () => {
    expect(classifyShardResult({ status: null, signal: 'SIGILL', error: undefined })).toMatchObject({
      kind: 'signal',
      signal: 'SIGILL',
    });
    expect(classifyShardResult({ status: null, signal: null, error: new Error('spawn failed') })).toMatchObject({
      kind: 'spawn-error',
    });
    expect(classifyShardResult({ status: null, signal: null, error: undefined })).toMatchObject({
      kind: 'abnormal-termination',
      exitCode: 1,
    });
  });

  test('formats a complete, secret-free shard failure with a rerun command', () => {
    const lines = formatShardFailure({
      files: ['test/a.test.ts', 'test/b.test.ts'],
      shardNumber: 2,
      totalShards: 20,
      windowsOnly: true,
      executable: 'C:\\Tools\\bun.exe',
      bunVersion: '1.3.13',
      result: { status: -1073741795, signal: null, error: undefined },
    });
    const output = lines.join('\n');
    expect(output).toContain('native runtime crash');
    expect(output).toContain('0xc000001d');
    expect(output).toContain('test/a.test.ts');
    expect(output).toContain('test/b.test.ts');
    expect(output).toContain('--windows-only --shards 20 --shard 2');
    expect(output).not.toContain('process.env');
  });

  test('refuses to format a successful shard result as a failure', () => {
    expect(() => formatShardFailure({
      files: ['test/a.test.ts'],
      shardNumber: 1,
      totalShards: 20,
      windowsOnly: true,
      executable: 'C:\\Tools\\bun.exe',
      bunVersion: '1.3.13',
      result: { status: 0, signal: null, error: undefined },
    })).toThrow('Cannot format a successful shard result as a failure');
  });

  test('formats the complete selected shard manifest', () => {
    expect(formatSelectedShardManifest(['a.test.ts', 'b.test.ts', 'c.test.ts', 'd.test.ts'], 2, 20)).toEqual([
      'Shard 2/20: 4 files',
      '  a.test.ts',
      '  b.test.ts',
      '  c.test.ts',
      '  d.test.ts',
    ]);
  });

  test('wires shard-specific dry runs through the CLI and rejects invalid shards', () => {
    const script = path.join(ROOT, 'scripts', 'test-free-shards.ts');
    const selected = spawnSync(process.execPath, [script, '--windows-only', '--shards', '20', '--shard', '2', '--dry-run'], {
      cwd: ROOT,
      encoding: 'utf-8',
    });
    expect(selected.status).toBe(0);
    expect(selected.stdout).toContain('Shard 2/20:');
    expect(selected.stdout).toContain('test/');

    const invalid = spawnSync(process.execPath, [script, '--windows-only', '--shards', '20', '--shard', '999', '--dry-run'], {
      cwd: ROOT,
      encoding: 'utf-8',
    });
    expect(invalid.status).not.toBe(0);
    expect(`${invalid.stdout}\n${invalid.stderr}`).toContain('--shard must be between 1 and 20');
  });
});
