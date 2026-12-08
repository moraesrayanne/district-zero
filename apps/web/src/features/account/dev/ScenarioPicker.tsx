import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { ScenarioPanel } from '@/shared/dev/ScenarioPanel';

import { accountKeys } from '../keys';
import { MockAccountRepository } from '../mock/repository';
import { getAccountRepository } from '../repository';

const SCENARIOS = [
  { id: 'default', label: 'Senha, 2FA e sessões', design: 'C1' },
  { id: 'loading', label: 'Carregando (esqueleto)', design: 'sem prancha' },
] as const;

type ScenarioId = (typeof SCENARIOS)[number]['id'];

// The password fields and the sessions are reached on the screen itself (C1); the skeleton is not.
export default function ScenarioPicker() {
  const queryClient = useQueryClient();
  const repository = getAccountRepository();
  const [scenario, setScenario] = useState<ScenarioId>('default');

  if (!(repository instanceof MockAccountRepository)) return null;

  function choose(id: string) {
    const chosen = SCENARIOS.find((candidate) => candidate.id === id);
    if (!chosen || !(repository instanceof MockAccountRepository)) return;
    setScenario(chosen.id);
    repository.reset();
    if (chosen.id === 'loading') repository.hold();
    void queryClient.resetQueries({ queryKey: accountKeys.all });
  }

  return (
    <ScenarioPanel label="Estado de Conta" value={scenario} options={SCENARIOS} onChange={choose} />
  );
}
