import { type CatalogEntry } from '../types';

export const systemEntries: readonly CatalogEntry[] = [
  {
    key: 'VERSION',
    category: 'system',
    name: 'Versão do arquivo',
    help: 'O número que o jogo usa para ler este arquivo; mudar quebraria a leitura.',
  },
];
