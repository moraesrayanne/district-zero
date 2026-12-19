import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { axe } from '@/test/axe';

import { PendingChanges, type PendingChangeItem } from './PendingChanges';

const NOW = new Date('2026-12-05T20:41:00-03:00');

const RAY: PendingChangeItem = {
  id: 'a',
  author: { kind: 'user', id: 1, name: 'Ray' },
  summary: 'alterou 3 opções do mundo',
  keys: ['ZombieLore.Speed', 'Sandbox.Loot'],
  at: '2026-12-05T20:32:00-03:00',
};

const JACK: PendingChangeItem = {
  id: 'b',
  author: { kind: 'user', id: 2, name: 'Jack' },
  summary: "instalou '69 Ford Mustang",
  keys: ['1 Mod ID'],
  at: '2026-12-05T20:10:00-03:00',
};

describe('PendingChanges', () => {
  it('renders nothing for an empty list', () => {
    const { container } = render(<PendingChanges items={[]} serverStatus="on" now={NOW} />);

    expect(container).toBeEmptyDOMElement();
  });

  it('shows the dashed "nothing pending" line when asked to', () => {
    render(<PendingChanges items={[]} serverStatus="on" showWhenEmpty now={NOW} />);

    expect(
      screen.getByText('Nenhuma mudança pendente. Tudo o que foi salvo já está valendo.'),
    ).toBeVisible();
  });

  it.each([
    [[RAY], 'on', '1 mudança pendente'],
    [[RAY, JACK], 'on', '2 mudanças pendentes'],
    [[RAY], 'off', '1 mudança gravada'],
    [[RAY, JACK], 'off', '2 mudanças gravadas'],
  ] as const)('titles %j with the server %s: "%s"', (items, serverStatus, title) => {
    render(<PendingChanges items={[...items]} serverStatus={serverStatus} now={NOW} />);

    expect(screen.getByRole('button', { name: new RegExp(title) })).toBeVisible();
    expect(screen.getByText('As mudanças valem na próxima vez que o jogo ligar.')).toBeVisible();
  });

  it('expands to the list with the author, the change and the time', async () => {
    const user = userEvent.setup();
    render(<PendingChanges items={[RAY, JACK]} serverStatus="on" now={NOW} />);

    const toggle = screen.getByRole('button', { name: /2 mudanças pendentes/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('list')).not.toBeInTheDocument();

    await user.click(toggle);

    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const rows = screen.getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('Ray alterou 3 opções do mundo');
    expect(rows[0]).toHaveTextContent('ZombieLore.Speed, Sandbox.Loot');
    expect(rows[0]).toHaveTextContent('há 9 min');
    expect(rows[1]).toHaveTextContent("Jack instalou '69 Ford Mustang");
  });

  it('signs an automatic change as the system', async () => {
    const user = userEvent.setup();
    const system: PendingChangeItem = {
      ...RAY,
      author: { kind: 'system' },
      summary: 'ajustou algo',
    };
    render(<PendingChanges items={[system]} serverStatus="on" now={NOW} />);

    await user.click(screen.getByRole('button', { name: /1 mudança pendente/ }));

    expect(screen.getByRole('listitem')).toHaveTextContent('Sistema ajustou algo');
  });

  it('discards one change by name and all at once', async () => {
    const user = userEvent.setup();
    const onDiscard = vi.fn();
    const onDiscardAll = vi.fn();
    render(
      <PendingChanges
        items={[RAY, JACK]}
        serverStatus="on"
        onDiscard={onDiscard}
        onDiscardAll={onDiscardAll}
        now={NOW}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Descartar todas' }));
    expect(onDiscardAll).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: /2 mudanças pendentes/ }));
    await user.click(
      screen.getByRole('button', {
        name: "Descartar a mudança de Jack: instalou '69 Ford Mustang",
      }),
    );
    expect(onDiscard).toHaveBeenCalledWith('b');
  });

  it('offers the restart only when given one, and a close that keeps the changes', async () => {
    const user = userEvent.setup();
    const onApply = vi.fn();
    const onDismiss = vi.fn();
    const { rerender } = render(<PendingChanges items={[RAY]} serverStatus="off" now={NOW} />);

    expect(
      screen.queryByRole('button', { name: 'Reiniciar para aplicar' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Fechar aviso/ })).not.toBeInTheDocument();

    rerender(
      <PendingChanges
        items={[RAY]}
        serverStatus="on"
        onApply={onApply}
        onDismiss={onDismiss}
        now={NOW}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Reiniciar para aplicar' }));
    await user.click(
      screen.getByRole('button', { name: 'Fechar aviso (não descarta as mudanças)' }),
    );

    expect(onApply).toHaveBeenCalledTimes(1);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('is read only on the phone: a sentence and a pointer to the computer', () => {
    render(<PendingChanges items={[RAY, JACK]} serverStatus="on" readOnly now={NOW} />);

    expect(screen.getByRole('heading', { name: '2 mudanças pendentes' })).toBeVisible();
    expect(
      screen.getByText(
        "Ray alterou 3 opções do mundo e Jack instalou '69 Ford Mustang. As mudanças valem na próxima vez que o jogo ligar.",
      ),
    ).toBeVisible();
    expect(screen.getByText('Para revisar ou descartar, use o computador.')).toBeVisible();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('has no accessibility violations, collapsed and expanded', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <PendingChanges
        items={[RAY, JACK]}
        serverStatus="on"
        onApply={vi.fn()}
        onDismiss={vi.fn()}
        now={NOW}
      />,
    );
    expect(await axe(container)).toHaveNoViolations();

    await user.click(screen.getByRole('button', { name: /2 mudanças pendentes/ }));
    expect(await axe(container)).toHaveNoViolations();
  });
});
