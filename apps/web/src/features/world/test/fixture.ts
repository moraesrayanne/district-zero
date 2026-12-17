import type { WorldCategory, WorldResponse, WorldSetting } from '@dz/shared';

// A small, made-up answer of GET /api/world for the tests of the Mundo screen: the shape is the
// API's, the values and the help texts are not read from any server. Only the categories that the
// tests look at have options; the counts are the ones of the catalog (330 in all).

const RAY = { kind: 'user', id: 1, name: 'Ray' } as const;
const JACK = { kind: 'user', id: 2, name: 'Jack' } as const;
const AT = '2026-12-01T12:00:00.000Z';

const FREQUENCY = [
  { value: 1, label: 'Nunca' },
  { value: 2, label: 'Rara' },
  { value: 3, label: 'Às vezes' },
  { value: 4, label: 'Frequente' },
];

export const POPULATION = {
  key: 'Zombies',
  name: 'População de zumbis',
  help: 'Quantidade geral de zumbis no mundo.',
  kind: 'enum',
  value: 4,
  default: 4,
  choices: [
    { value: 1, label: 'Insano' },
    { value: 2, label: 'Muito alta' },
    { value: 3, label: 'Alta' },
    { value: 4, label: 'Normal' },
    { value: 5, label: 'Baixa' },
    { value: 6, label: 'Nenhuma' },
  ],
  drives: {
    key: 'ZombieConfig.PopulationMultiplier',
    values: { '1': 4, '2': 3, '3': 2, '4': 1, '5': 0.5, '6': 0 },
  },
} satisfies WorldSetting;

export const MULTIPLIER = {
  key: 'ZombieConfig.PopulationMultiplier',
  name: 'Multiplicador de população',
  help: 'Ajuste fino da população.',
  kind: 'float',
  value: 1.0,
  default: 1.0,
  min: 0,
  max: 4,
  unit: '×',
  drivenBy: { key: 'Zombies', name: 'População de zumbis', exceptValue: 4 },
} satisfies WorldSetting;

export const DELETE_LIMIT = {
  key: 'ZombieConfig.ZombiesCountBeforeDelete',
  name: 'Limite de zumbis antes de apagar',
  help: 'Quando uma área passa desse número, o jogo apaga os excedentes.',
  kind: 'int',
  value: 300,
  default: 300,
  min: 0,
  max: 5000,
  unit: 'zumbis',
  caution: true,
} satisfies WorldSetting;

export const NIGHT = {
  key: 'NightLength',
  name: 'Duração da noite',
  help: 'Quanto dura a noite em relação ao dia.',
  kind: 'enum',
  value: 2,
  default: 2,
  choices: [
    { value: 1, label: 'Curta' },
    { value: 2, label: 'Normal' },
    { value: 3, label: 'Longa' },
  ],
  lastChange: { author: RAY, at: AT },
} satisfies WorldSetting;

export const DAY = {
  key: 'DayLength',
  name: 'Duração do dia',
  help: 'Quanto dura o dia no jogo.',
  kind: 'enum',
  value: 2,
  default: 2,
  choices: [
    { value: 1, label: 'Curta' },
    { value: 2, label: 'Normal' },
    { value: 3, label: 'Longa' },
  ],
  pending: { changeId: 7, value: 3, author: JACK, createdAt: AT },
} satisfies WorldSetting;

export const LOOT_ROLLS = {
  key: 'RollsMultiplier',
  name: 'Multiplicador de sorteios de loot',
  help: 'Quantas vezes o jogo sorteia itens em cada recipiente.',
  kind: 'float',
  value: 1.5,
  default: 1.0,
  min: 0.1,
  max: 100,
} satisfies WorldSetting;

export const GENERATOR = {
  key: 'AllowExteriorGenerator',
  name: 'Gerador do lado de fora',
  help: 'Deixa ligar geradores fora das casas.',
  kind: 'bool',
  value: true,
  default: true,
} satisfies WorldSetting;

export const HELICOPTER = {
  key: 'Helicopter',
  name: 'Frequência do helicóptero',
  help: 'O helicóptero passa atraindo zumbis.',
  kind: 'enum',
  value: 3,
  default: 2,
  choices: FREQUENCY,
} satisfies WorldSetting;

export const MAPS = {
  key: 'Map',
  name: 'Mapas',
  help: 'Os mapas do mundo, separados por ponto e vírgula.',
  kind: 'text',
  value: 'Muldraugh, KY',
  hint: 'Separados por ponto e vírgula',
} satisfies WorldSetting;

export const UNDESCRIBED = {
  key: 'SomeMod.HiddenSwitch',
  name: 'SomeMod.HiddenSwitch',
  help: 'Sem descrição em português ainda.',
  kind: 'bool',
  value: false,
  undescribed: true,
} satisfies WorldSetting;

export const VERSION = {
  key: 'VERSION',
  name: 'Versão do arquivo',
  help: 'Escrita pelo jogo.',
  kind: 'int',
  value: 6,
  readOnly: { reason: 'Escrita pelo jogo, o painel só mostra.' },
} satisfies WorldSetting;

const COUNTS: Readonly<Record<WorldCategory['id'], number>> = {
  'zombie-population': 18,
  'zombie-behavior': 24,
  time: 14,
  nature: 22,
  utilities: 8,
  loot: 41,
  xp: 16,
  character: 38,
  combat: 21,
  vehicles: 19,
  building: 17,
  'meta-events': 23,
  'world-map': 27,
  mods: 31,
  system: 11,
};

const NAMES: Readonly<Record<WorldCategory['id'], string>> = {
  'zombie-population': 'População de zumbis',
  'zombie-behavior': 'Zumbis (comportamento)',
  time: 'Tempo e calendário',
  nature: 'Clima e natureza',
  utilities: 'Eletricidade e água',
  loot: 'Loot',
  xp: 'XP e progressão',
  character: 'Personagem e sobrevivência',
  combat: 'Combate',
  vehicles: 'Veículos',
  building: 'Construção',
  'meta-events': 'Metaeventos e mundo',
  'world-map': 'Mundo e mapa',
  mods: 'Mods',
  system: 'Sistema (somente leitura)',
};

const OPTIONS: Partial<Record<WorldCategory['id'], WorldSetting[]>> = {
  'zombie-population': [POPULATION, MULTIPLIER, DELETE_LIMIT],
  time: [DAY, NIGHT],
  loot: [LOOT_ROLLS],
  building: [GENERATOR],
  'meta-events': [HELICOPTER],
  'world-map': [MAPS],
  system: [VERSION],
};

export function worldFixture(): WorldResponse {
  return structuredClone(build());
}

function build(): WorldResponse {
  const ids = Object.keys(COUNTS) as WorldCategory['id'][];
  return {
    categories: ids.map((id) => ({
      id,
      name: NAMES[id],
      count: COUNTS[id],
      ...(id === 'mods' ? { note: 'Um grupo por mod instalado' } : {}),
      groups:
        id === 'mods'
          ? [
              {
                name: 'Skill Recovery Journal',
                abbr: 'SRJ',
                workshopId: '3045523134',
                settings: [UNDESCRIBED],
              },
              {
                name: 'Item Condition Overlay',
                abbr: 'ICO',
                workshopId: '2200148440',
                emptyNote: 'Este mod ainda não tem opções no catálogo.',
                settings: [],
              },
            ]
          : OPTIONS[id]
            ? [{ settings: OPTIONS[id] }]
            : [],
    })),
  };
}
