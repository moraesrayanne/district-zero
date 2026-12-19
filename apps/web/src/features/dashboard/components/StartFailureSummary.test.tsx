import type { StartFailure } from '@dz/shared';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { axe } from '@/test/axe';

import { StartFailureSummary } from './StartFailureSummary';

const TIMEOUT: StartFailure = {
  reason: 'timeout',
  attemptStartedAt: '2026-12-08T23:04:00.000Z',
  failedAt: '2026-12-08T23:14:00.000Z',
  timeoutMinutes: 10,
  lines: ['LOG  : Loading world'],
  truncated: false,
};

describe('StartFailureSummary', () => {
  it('reads the reason and the lines, and points to the computer to undo', () => {
    render(<StartFailureSummary failure={TIMEOUT} />);

    expect(screen.getByText('O servidor não terminou de ligar em 10 minutos')).toBeVisible();
    expect(screen.getByText(/Tentativa das 20:04, falhou às 20:14/)).toBeVisible();
    expect(screen.getByText('LOG : Loading world')).toBeVisible();
    expect(screen.getByText('Para desfazer as mudanças, use o computador.')).toBeVisible();
  });

  it('has no button and no link: it only reads', () => {
    render(<StartFailureSummary failure={TIMEOUT} />);

    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('shows the lines of the sample server, which has no reason to give', () => {
    render(<StartFailureSummary sampleLines={['linha 1', 'linha 2']} />);

    expect(screen.getByText(/linha 1\s+linha 2/)).toBeVisible();
    expect(screen.queryByText(/Não foi possível ler o motivo/)).not.toBeInTheDocument();
  });

  it('says what it could not read, and still points to the computer', () => {
    render(<StartFailureSummary failure={undefined} />);

    expect(screen.getByText('Não foi possível ler o motivo desta tentativa')).toBeVisible();
    expect(screen.getByText('Não foi possível ler o log desta tentativa.')).toBeVisible();
    expect(screen.getByText('Para desfazer as mudanças, use o computador.')).toBeVisible();
  });

  it('has no accessibility violations', async () => {
    const { container } = render(<StartFailureSummary failure={TIMEOUT} />);

    expect(await axe(container)).toHaveNoViolations();
  });
});
