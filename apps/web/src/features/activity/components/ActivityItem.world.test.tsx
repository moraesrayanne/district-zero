import type { ActivityAction } from '@dz/shared';
import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { axe } from '@/test/axe';
import { makeActivityItem } from '@/test/msw';
import { renderWithProviders } from '@/test/render';

import { ActivityItem } from './ActivityItem';

const RAY = { kind: 'user', id: 1, name: 'Ray' } as const;

type Details = NonNullable<NonNullable<Parameters<typeof makeActivityItem>[0]>['details']>;

async function renderItem(...args: Parameters<typeof makeActivityItem>) {
  return renderWithProviders(
    <ul>
      <ActivityItem item={makeActivityItem(...args)} />
    </ul>,
  );
}

describe('ActivityItem: the options of the Mundo', () => {
  it('shows a request of 3 options as one line with the author and before and after', async () => {
    await renderItem({
      author: RAY,
      action: 'changes.created',
      details: {
        type: 'sandbox.set',
        count: 3,
        settings: [
          { key: 'Zombies', name: 'População de zumbis', before: 'Normal', after: 'Baixa' },
          { key: 'NightLength', name: 'Duração da noite', before: 'Normal', after: 'Longa' },
          {
            key: 'Helicopter',
            name: 'Frequência do helicóptero',
            before: 'Rara',
            after: 'Frequente',
          },
        ],
      },
    });

    expect(screen.getByText('Ray')).toBeInTheDocument();
    expect(screen.getByText(/alterou 3 opções do Mundo/)).toBeInTheDocument();
    const options = within(screen.getByRole('list', { name: 'Opções do Mundo' })).getAllByRole(
      'listitem',
    );
    expect(options).toHaveLength(3);
    expect(options[0]).toHaveTextContent(/População de zumbis:\s*Normal.*Baixa/);
    expect(options[2]).toHaveTextContent(/Frequência do helicóptero:\s*Rara.*Frequente/);
  });

  it('says "e mais N" past the first 15', async () => {
    await renderItem({
      author: RAY,
      action: 'changes.created',
      details: {
        type: 'sandbox.set',
        count: 18,
        settings: Array.from({ length: 15 }, (_, index) => ({
          key: `K${index}`,
          name: `Opção ${index}`,
          before: 'a',
          after: 'b',
        })),
      },
    });

    expect(screen.getByText(/alterou 18 opções do Mundo/)).toBeInTheDocument();
    expect(
      screen.getAllByRole('listitem').filter((li) => li.closest('ul[aria-label]')),
    ).toHaveLength(16);
    expect(screen.getByText('e mais 3')).toBeInTheDocument();
  });

  it.each<[string, ActivityAction, Details, RegExp]>([
    [
      'a discard',
      'changes.discarded',
      { count: 1, changes: [{ type: 'sandbox.set', title: 'Duração da noite' }] },
      /descartou uma mudança pendente/,
    ],
    [
      'a replacement',
      'changes.replaced',
      { replaced: { type: 'sandbox.set', title: 'Duração da noite' } },
      /substituiu uma mudança pendente de outra pessoa em Duração da noite/,
    ],
    [
      'an edit outside the dashboard',
      'changes.outside_edit',
      { keys: ['NightLength'] },
      /viu o arquivo de opções do mundo ser editado fora do painel/,
    ],
  ])('tells %s', async (_name, action, details, text) => {
    const { container } = await renderItem({ author: RAY, action, details });

    expect(screen.getByText(text)).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('signs an automatic application as Sistema and has no accessibility violations', async () => {
    const { container } = await renderItem({
      author: { kind: 'system' },
      action: 'changes.applied',
      details: {
        settings: [
          { key: 'Zombies', name: 'População de zumbis', before: 'Normal', after: 'Baixa' },
        ],
        mods: [],
      },
    });

    expect(screen.getByText('Sistema')).toBeInTheDocument();
    expect(screen.getByText(/aplicou as mudanças pendentes/)).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });
});
