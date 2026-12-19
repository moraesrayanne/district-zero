import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { groupKey } from '../group-key';
import { qrPath } from '../qr-path';
import { QrCode } from './QrCode';

describe('qrPath', () => {
  it('draws one square for each dark module and none for the light ones', () => {
    expect(
      qrPath([
        [true, false],
        [false, true],
      ]),
    ).toBe('M0 0h1v1h-1zM1 1h1v1h-1z');
  });

  it('is empty for a matrix with no dark module', () => {
    expect(qrPath([[false]])).toBe('');
  });
});

describe('QrCode', () => {
  it('is an svg with the label, dark on a light box', () => {
    render(<QrCode value="otpauth://totp/Example:ana?secret=AAAA" />);

    const svg = screen.getByRole('img', { name: 'QR code para cadastrar no app autenticador' });
    expect(svg.tagName.toLowerCase()).toBe('svg');
    expect(svg.parentElement).toHaveClass('bg-text');
    expect(svg.querySelector('path')).toHaveAttribute('fill', 'var(--dz-bg)');
  });
});

describe('groupKey', () => {
  it('splits the key in groups of four, with no space left at the end', () => {
    expect(groupKey('ABCDEFGHIJKLMNOP')).toBe('ABCD EFGH IJKL MNOP');
    expect(groupKey('ABCDEFGHIJ')).toBe('ABCD EFGH IJ');
    expect(groupKey('ABCD')).toBe('ABCD');
  });
});
