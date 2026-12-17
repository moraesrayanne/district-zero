import type { Alert } from '@dz/shared';

import { Banner } from '@/shared/ui/Banner';

type GameUpdate = Extract<Alert, { kind: 'game.update_available' }>;

// Informative: nothing to do, the game is downloaded on the next start.
export function GameUpdateBanner({ alert }: { alert: GameUpdate }) {
  return (
    <Banner
      tone="neutral"
      title="Nova versão do jogo"
      description={`Há uma versão mais nova do jogo no branch "${alert.data.branch}". Ela é baixada sozinha no próximo Ligar.`}
    />
  );
}
