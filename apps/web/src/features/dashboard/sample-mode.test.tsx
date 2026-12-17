import { screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { http, HttpResponse, makeAutoShutdownState, server } from '@/test/msw';
import { renderApp } from '@/test/render-app';

import { DASHBOARD_MOCK } from './config';
import { createSampleSnapshot, sampleTime } from './mock/data';
import type { MockDashboardRepository } from './mock/repository';
import { getDashboardRepository } from './repository';

const OFFLINE_MESSAGE = 'Sem comunicação com o servidor';

const opened: string[] = [];

class RecordingEventSource {
  constructor(url: string) {
    opened.push(url);
  }
  addEventListener = () => undefined;
  close = () => undefined;
}

beforeEach(() => {
  opened.length = 0;
  vi.stubGlobal('EventSource', RecordingEventSource);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the sample mode of the Painel', () => {
  it('is on by default', () => {
    expect(DASHBOARD_MOCK).toBe(true);
  });

  it('keeps the simulated automatic shutdown and never asks the API for it', async () => {
    let asked = 0;
    server.use(
      http.get('/api/auto-shutdown', () => {
        asked += 1;
        return HttpResponse.json(makeAutoShutdownState());
      }),
    );
    await renderApp('/');
    await screen.findByText('Jogadores online', {}, { timeout: 5000 });

    expect(screen.getByRole('switch', { name: 'Desligamento automático' })).toBeEnabled();
    expect(screen.queryByText('Sem informação')).not.toBeInTheDocument();
    expect(screen.queryByText('Ainda não ativo')).not.toBeInTheDocument();
    expect(asked).toBe(0);
  });

  it('opens no stream and shows no connection warning', async () => {
    await renderApp('/');
    await screen.findByText('Jogadores online', {}, { timeout: 5000 });

    expect(opened).toEqual([]);
    expect(screen.queryByText(OFFLINE_MESSAGE)).not.toBeInTheDocument();
  });

  it('shows the warning only in the scenario that asks for it', async () => {
    const repository = getDashboardRepository() as MockDashboardRepository;
    await renderApp('/');
    await screen.findByText('Jogadores online', {}, { timeout: 5000 });

    repository.load(
      createSampleSnapshot({
        status: 'offline',
        resumeStatus: 'on',
        lastResponseAt: sampleTime(20, 31),
      }),
    );

    await waitFor(() => {
      expect(screen.getAllByText(OFFLINE_MESSAGE).length).toBeGreaterThan(0);
    });
    expect(opened).toEqual([]);

    repository.load(createSampleSnapshot());
    await waitFor(() => {
      expect(screen.queryByText(OFFLINE_MESSAGE)).not.toBeInTheDocument();
    });
  });
});
