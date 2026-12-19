import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { resetTranslationCache } from '@/features/mods/hooks/useTranslatedDescription';
import { axe } from '@/test/axe';
import { modsState } from '@/test/msw';
import { renderApp } from '@/test/render-app';

type User = ReturnType<typeof userEvent.setup>;

interface Fakes {
  language: string;
  confidence?: number;
  availability?: string;
  translate?: (text: string) => Promise<string>;
}

function stubBrowser({
  language,
  confidence = 0.95,
  availability = 'available',
  translate = (text) => Promise.resolve(`PT ${text}`),
}: Fakes) {
  const translateSpy = vi.fn(translate);
  vi.stubGlobal('LanguageDetector', {
    create: () =>
      Promise.resolve({
        detect: () => Promise.resolve([{ detectedLanguage: language, confidence }]),
      }),
  });
  vi.stubGlobal('Translator', {
    availability: () => Promise.resolve(availability),
    create: () => Promise.resolve({ translate: translateSpy }),
  });
  return translateSpy;
}

async function openDetails(user: User) {
  await renderApp('/mods');
  await user.click(await screen.findByRole('button', { name: 'Example Library' }));
  return screen.findByRole('dialog', { name: 'Example Library' });
}

beforeEach(() => {
  modsState.reset();
  resetTranslationCache();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Translation of the description', () => {
  it('shows the skeleton, then the text in Portuguese with the language it came from', async () => {
    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    stubBrowser({ language: 'en', translate: async (text) => (await gate, `PT ${text}`) });
    const user = userEvent.setup();
    const dialog = await openDetails(user);

    expect(await within(dialog).findByText('Traduzindo a descrição')).toBeInTheDocument();
    release?.();

    expect(await within(dialog).findByText('Traduzido do inglês')).toBeInTheDocument();
    expect(within(dialog).getByText(/PT Shared code for the examples/)).toBeInTheDocument();
    expect(within(dialog).queryByText('Traduzindo a descrição')).not.toBeInTheDocument();
    expect(await axe(dialog)).toHaveNoViolations();
  });

  it('keeps the links as they were', async () => {
    stubBrowser({ language: 'en' });
    const user = userEvent.setup();
    const dialog = await openDetails(user);

    const guide = await within(dialog).findByRole('link', { name: /the guide/ });
    expect(guide).toHaveAttribute('href', 'https://example.com/guide');
  });

  it('goes back to the original text and to the translation again', async () => {
    stubBrowser({ language: 'en' });
    const user = userEvent.setup();
    const dialog = await openDetails(user);

    await user.click(await within(dialog).findByRole('button', { name: 'Ver original' }));
    expect(within(dialog).getByText(/^Shared code for the examples/)).toBeInTheDocument();
    expect(within(dialog).getByText('Texto original, em inglês')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Ver tradução' }));
    expect(within(dialog).getByText(/PT Shared code for the examples/)).toBeInTheDocument();
  });

  it('does not translate a description that is already in Portuguese', async () => {
    const translate = stubBrowser({ language: 'pt' });
    const user = userEvent.setup();
    const dialog = await openDetails(user);

    expect(await within(dialog).findByText(/Shared code for the examples/)).toBeInTheDocument();
    expect(translate).not.toHaveBeenCalled();
    expect(within(dialog).queryByText(/Traduzido do/)).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Ver original' })).not.toBeInTheDocument();
  });

  it('shows the original when the detector is not sure', async () => {
    const translate = stubBrowser({ language: 'en', confidence: 0.3 });
    const user = userEvent.setup();
    const dialog = await openDetails(user);

    expect(await within(dialog).findByText(/Shared code for the examples/)).toBeInTheDocument();
    expect(translate).not.toHaveBeenCalled();
    expect(within(dialog).queryByText(/Traduzido do/)).not.toBeInTheDocument();
  });

  it('shows the original when the browser has no model for the language', async () => {
    const translate = stubBrowser({ language: 'en', availability: 'unavailable' });
    const user = userEvent.setup();
    const dialog = await openDetails(user);

    expect(await within(dialog).findByText(/Shared code for the examples/)).toBeInTheDocument();
    expect(translate).not.toHaveBeenCalled();
    expect(within(dialog).queryByText(/Traduzido do/)).not.toBeInTheDocument();
  });

  it('shows the original, with no error, when the translation fails', async () => {
    stubBrowser({ language: 'en', translate: () => Promise.reject(new Error('model failed')) });
    const user = userEvent.setup();
    const dialog = await openDetails(user);

    await waitFor(() => {
      expect(within(dialog).queryByText('Traduzindo a descrição')).not.toBeInTheDocument();
    });
    expect(within(dialog).getByText(/Shared code for the examples/)).toBeInTheDocument();
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/Traduzido do/)).not.toBeInTheDocument();
  });

  it('works as before in a browser without the translator', async () => {
    const user = userEvent.setup();
    const dialog = await openDetails(user);

    expect(await within(dialog).findByText(/Shared code for the examples/)).toBeInTheDocument();
    expect(within(dialog).queryByText(/Traduzido do/)).not.toBeInTheDocument();
  });
});
