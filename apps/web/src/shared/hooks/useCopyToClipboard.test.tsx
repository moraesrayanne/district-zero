import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useCopyToClipboard } from './useCopyToClipboard';

function stubClipboard(writeText: (text: string) => Promise<void>) {
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText },
    configurable: true,
  });
}

afterEach(() => {
  vi.useRealTimers();
});

describe('useCopyToClipboard', () => {
  it('copies the text, says so, and forgets it after a moment', async () => {
    vi.useFakeTimers();
    const writeText = vi.fn(() => Promise.resolve());
    stubClipboard(writeText);
    const { result } = renderHook(() => useCopyToClipboard());

    let copied = false;
    await act(async () => {
      copied = await result.current.copy('ABCD');
    });

    expect(copied).toBe(true);
    expect(writeText).toHaveBeenCalledWith('ABCD');
    expect(result.current.copied).toBe(true);

    act(() => {
      vi.advanceTimersByTime(2500);
    });
    expect(result.current.copied).toBe(false);
  });

  it('answers false and does not say "copied" when the browser refuses', async () => {
    stubClipboard(() => Promise.reject(new Error('denied')));
    const { result } = renderHook(() => useCopyToClipboard());

    let copied = true;
    await act(async () => {
      copied = await result.current.copy('ABCD');
    });

    expect(copied).toBe(false);
    expect(result.current.copied).toBe(false);
  });

  it('answers false on a page without the clipboard', async () => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
    const { result } = renderHook(() => useCopyToClipboard());

    let copied = true;
    await act(async () => {
      copied = await result.current.copy('ABCD');
    });

    expect(copied).toBe(false);
  });
});
