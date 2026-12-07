import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { installMatchMedia, setViewportWidth } from '@/test/match-media';

import { MOBILE_QUERY, useIsMobile } from './useIsMobile';

function Probe() {
  return <p>{useIsMobile() ? 'celular' : 'computador'}</p>;
}

describe('useIsMobile', () => {
  it('cuts at 767 px', () => {
    expect(MOBILE_QUERY).toBe('(max-width: 767px)');
  });

  it.each([
    [375, 'celular'],
    [767, 'celular'],
    [768, 'computador'],
    [1280, 'computador'],
  ])('reads %i px as %s', (width, expected) => {
    installMatchMedia(width);
    render(<Probe />);

    expect(screen.getByText(expected)).toBeInTheDocument();
  });

  it('follows the media query when the screen is rotated', () => {
    installMatchMedia(375);
    render(<Probe />);
    expect(screen.getByText('celular')).toBeInTheDocument();

    setViewportWidth(844);
    expect(screen.getByText('computador')).toBeInTheDocument();

    setViewportWidth(390);
    expect(screen.getByText('celular')).toBeInTheDocument();
  });
});
