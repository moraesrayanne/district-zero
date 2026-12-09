import { describe, expect, it } from 'vitest';

import { BACKUP_FAILURE_REASONS, BACKUP_FAILURE_TEXT, backupFailureText } from './reasons';

describe('backupFailureText', () => {
  it('has a summary and a detail for every code', () => {
    for (const code of BACKUP_FAILURE_REASONS) {
      expect(BACKUP_FAILURE_TEXT[code].summary).not.toBe('');
      expect(BACKUP_FAILURE_TEXT[code].detail).not.toBe('');
    }
  });

  it('says "another reason" for a code it does not know', () => {
    expect(backupFailureText('from_a_newer_script')).toBe(BACKUP_FAILURE_TEXT.unknown);
    expect(backupFailureText('missed').summary).toBe('nenhum backup começou na janela das 03:00');
  });
});
