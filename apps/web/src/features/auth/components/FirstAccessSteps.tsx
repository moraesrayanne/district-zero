import { cn } from '@/shared/utils/cn';

export type FirstAccessStage = 'password' | 'scan' | 'confirm';

const STAGES: { id: FirstAccessStage; label: string }[] = [
  { id: 'password', label: 'Senha' },
  { id: 'scan', label: 'App autenticador' },
  { id: 'confirm', label: 'Confirmar' },
];

// The three bars of DZ Login: the ones already reached are lit, the current label is brighter.
// The API has two steps; the second one shows two of these stages.
export function FirstAccessSteps({ current }: { current: FirstAccessStage }) {
  const currentIndex = STAGES.findIndex(({ id }) => id === current);

  return (
    <ol aria-label="Primeiro acesso" className="flex gap-1.5">
      {STAGES.map(({ id, label }, index) => (
        <li key={id} aria-current={index === currentIndex ? 'step' : undefined} className="flex-1">
          <div
            className={cn('h-[3px] rounded-[2px]', index <= currentIndex ? 'bg-text' : 'bg-border')}
          />
          <p
            className={cn(
              'mt-[7px] text-[11.5px] font-medium',
              index === currentIndex ? 'text-text' : 'text-text-muted',
            )}
          >
            {label}
          </p>
        </li>
      ))}
    </ol>
  );
}
