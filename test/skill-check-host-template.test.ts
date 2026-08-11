import { describe, expect, test } from 'bun:test';
import { isHostOnlyTemplateOutput } from '../scripts/discover-skills';

describe('skill-check host-only templates', () => {
  test('recognizes the Claude host-generated skill', () => {
    expect(isHostOnlyTemplateOutput('claude/SKILL.md')).toBe(true);
  });

  test('keeps the exception narrow', () => {
    expect(isHostOnlyTemplateOutput('codex/SKILL.md')).toBe(false);
    expect(isHostOnlyTemplateOutput('missing/SKILL.md')).toBe(false);
  });
});
