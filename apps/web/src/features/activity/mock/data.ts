import type { Author } from '@dz/shared';

import type { ActivityAuthorOption, ActivityDay } from '../types';

const RAY: Author = { kind: 'user', id: 1, name: 'Ray' };
const JACK: Author = { kind: 'user', id: 2, name: 'Jack' };
const SYSTEM: Author = { kind: 'system' };

export const SAMPLE_AUTHORS: ActivityAuthorOption[] = [
  { value: 'all', label: 'Todos' },
  { value: '1', label: 'Ray' },
  { value: '2', label: 'Jack' },
  { value: 'system', label: 'Sistema' },
];

// The week of the design (DZ Atividade): names, times and texts are all made up.
export const SAMPLE_DAYS: ActivityDay[] = [
  {
    label: 'Hoje · sexta, 05 dez',
    entries: [
      {
        id: 'a1',
        time: '20:41',
        author: SYSTEM,
        kind: 'power',
        text: 'desligou o servidor por inatividade',
        detail: '30 min sem jogadores.',
      },
      {
        id: 'a2',
        time: '20:14',
        author: RAY,
        kind: 'power',
        text: 'ligou o servidor',
        detail: "Aplicou 2 mudanças: 3 opções do mundo e '69 Ford Mustang.",
      },
      {
        id: 'a3',
        time: '20:09',
        author: JACK,
        kind: 'mod',
        text: "instalou '69 Ford Mustang",
        detail: 'Mod IDs: 69fordMustang, 69fordMustangExtra',
      },
      {
        id: 'a4',
        time: '19:57',
        author: RAY,
        kind: 'world',
        text: 'alterou 3 opções do mundo',
        diff: [
          { name: 'Duração da noite', before: 'Normal', after: 'Sempre noite' },
          { name: 'Corte de água', before: '0 a 30 dias', after: '0 a 2 meses' },
          { name: 'Frequência do helicóptero', before: 'Uma vez', after: 'Nunca' },
        ],
      },
      {
        id: 'a5',
        time: '03:00',
        author: SYSTEM,
        kind: 'backup',
        failed: true,
        text: 'não conseguiu criar o backup',
        detail: 'Disco cheio: faltaram 2,1 GB.',
      },
    ],
  },
  {
    label: 'Ontem · quinta, 04 dez',
    entries: [
      {
        id: 'a6',
        time: '23:10',
        author: JACK,
        kind: 'power',
        text: 'reiniciou o servidor',
        detail: '2 jogadores online foram desconectados.',
      },
      {
        id: 'a7',
        time: '21:32',
        author: JACK,
        kind: 'mod',
        text: 'removeu Improvised Silencers (versão antiga)',
        detail: 'Confirmado com senha.',
      },
      {
        id: 'a8',
        time: '17:40',
        author: SYSTEM,
        kind: 'power',
        text: 'desligou o servidor por inatividade',
        detail: '30 min sem jogadores.',
      },
      {
        id: 'a9',
        time: '03:00',
        author: SYSTEM,
        kind: 'backup',
        text: 'criou um backup',
        detail: '2,3 GB · automático',
      },
    ],
  },
];
