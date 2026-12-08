import { WORLD_CATEGORIES } from '../catalog';
import type { SettingChoice, WorldCategory, WorldConflict, WorldGroup } from '../types';

// Sample data, copied from DZ Mundo (docs/design): the options, the help texts and the values are
// the design's, never read from a real server. Each category shows only a few of its options.

function choices(...labels: string[]): SettingChoice[] {
  return labels.map((label) => ({ value: label, label }));
}

const FREQUENCY = choices(
  'Nunca',
  'Extremamente rara',
  'Rara',
  'Às vezes',
  'Frequente',
  'Muito frequente',
);

const POPULATION_MULTIPLIER = {
  Insano: '4,00',
  'Muito alta': '3,00',
  Alta: '2,00',
  Normal: '1,00',
  Baixa: '0,50',
  Nenhuma: '0,00',
};

const RAY = { kind: 'user', id: 1, name: 'Ray' } as const;
const JACK = { kind: 'user', id: 2, name: 'Jack' } as const;

const SETTINGS_BY_CATEGORY: Record<string, WorldGroup[]> = {
  'zombie-population': [
    {
      settings: [
        {
          key: 'Zombies',
          name: 'População de zumbis',
          help: 'Quantidade geral de zumbis no mundo. Afeta a dificuldade mais do que qualquer outra opção.',
          kind: 'enum',
          value: 'Normal',
          default: 'Normal',
          choices: choices('Insano', 'Muito alta', 'Alta', 'Normal', 'Baixa', 'Nenhuma'),
          link: 'Mudar também muda o Multiplicador de população, logo abaixo.',
          drives: { key: 'ZombieConfig.PopulationMultiplier', values: POPULATION_MULTIPLIER },
        },
        {
          key: 'ZombieConfig.PopulationMultiplier',
          name: 'Multiplicador de população',
          help: 'Ajuste fino da população. Muda sozinho quando você escolhe uma População de zumbis.',
          kind: 'float',
          value: '1,00',
          default: '1,00',
          min: 0,
          max: 4,
          unit: '×',
          drivenBy: { key: 'Zombies', name: 'População de zumbis', exceptValue: 'Normal' },
        },
        {
          key: 'ZombieConfig.ZombiesCountBeforeDelete',
          name: 'Limite de zumbis antes de apagar',
          help: 'Quando uma área passa desse número, o jogo apaga os excedentes para poupar desempenho.',
          kind: 'int',
          value: '300',
          default: '300',
          min: 0,
          max: 5000,
          unit: 'zumbis',
          caution: true,
        },
        {
          key: 'ZombieConfig.RespawnHours',
          name: 'Tempo para reaparecer',
          help: 'Horas até zumbis voltarem a uma área já limpa. Use 0 para nunca reaparecerem.',
          kind: 'float',
          value: '72',
          default: '72',
          min: 0,
          max: 8760,
          unit: 'horas',
        },
      ],
    },
  ],
  'zombie-behavior': [
    {
      settings: [
        {
          key: 'ZombieLore.Speed',
          name: 'Velocidade',
          help: 'Como os zumbis se movem. "Corredores rápidos" muda bastante o ritmo do jogo.',
          kind: 'enum',
          value: 'Cambaleantes rápidos',
          default: 'Cambaleantes rápidos',
          choices: choices(
            'Corredores rápidos',
            'Cambaleantes rápidos',
            'Cambaleantes',
            'Aleatória',
          ),
        },
        {
          key: 'ZombieLore.Transmission',
          name: 'Transmissão da infecção',
          help: 'Como a infecção passa para os jogadores.',
          kind: 'enum',
          value: 'Sangue e saliva',
          default: 'Sangue e saliva',
          choices: choices('Sangue e saliva', 'Só saliva', 'Todos já infectados', 'Nenhuma'),
        },
        {
          key: 'ZombieLore.Memory',
          name: 'Memória',
          help: 'Quanto tempo um zumbi continua procurando depois de perder você de vista.',
          kind: 'enum',
          value: 'Normal',
          default: 'Normal',
          choices: choices('Longa', 'Normal', 'Curta', 'Nenhuma', 'Aleatória'),
        },
      ],
    },
  ],
  time: [
    {
      settings: [
        {
          key: 'DayLength',
          name: 'Duração do dia',
          help: 'Quanto tempo real dura um dia inteiro no jogo.',
          kind: 'enum',
          value: '1 h 30 min',
          default: '1 h 30 min',
          choices: choices('15 min', '30 min', '1 h', '1 h 30 min', '2 h', '3 h', '4 h', '5 h'),
        },
        {
          key: 'NightLength',
          name: 'Duração da noite',
          help: 'Tempo entre o anoitecer e o amanhecer. "Sempre noite" deixa o mundo escuro o tempo todo.',
          kind: 'enum',
          value: 'Sempre noite',
          default: 'Normal',
          choices: choices('Sempre noite', 'Longa', 'Normal', 'Curta', 'Sempre dia'),
          modifiedBy: RAY,
        },
        {
          key: 'StartMonth',
          name: 'Mês de início',
          help: 'Mês em que o mundo começa. Define o clima dos primeiros dias.',
          kind: 'enum',
          value: 'Julho',
          default: 'Julho',
          choices: choices(
            'Janeiro',
            'Fevereiro',
            'Março',
            'Abril',
            'Maio',
            'Junho',
            'Julho',
            'Agosto',
            'Setembro',
            'Outubro',
            'Novembro',
            'Dezembro',
          ),
        },
      ],
    },
  ],
  nature: [
    {
      settings: [
        {
          key: 'FishAbundance',
          name: 'Quantidade de peixes',
          help: 'Quantos peixes existem em rios e lagos.',
          kind: 'enum',
          value: 'Normal',
          default: 'Pobre',
          choices: choices('Muito pobre', 'Pobre', 'Normal', 'Abundante', 'Muito abundante'),
        },
        {
          key: 'PlaceDirtAboveground',
          name: 'Terra acima do chão',
          help: 'Permite colocar terra em andares superiores, como telhados.',
          kind: 'bool',
          value: false,
          default: false,
          caution: true,
        },
        {
          key: 'ErosionSpeed',
          name: 'Velocidade da natureza',
          help: 'Quão rápido mato, árvores e rachaduras tomam conta das cidades.',
          kind: 'enum',
          value: 'Normal (100 dias)',
          default: 'Normal (100 dias)',
          choices: choices(
            'Muito rápida (20 dias)',
            'Rápida (50 dias)',
            'Normal (100 dias)',
            'Lenta (200 dias)',
            'Muito lenta (500 dias)',
          ),
        },
      ],
    },
  ],
  utilities: [
    {
      settings: [
        {
          key: 'WaterShut',
          name: 'Corte de água',
          help: 'Quando a água encanada deixa de funcionar no mundo.',
          kind: 'enum',
          value: '0 a 2 meses',
          default: '0 a 30 dias',
          choices: choices(
            'Instantâneo',
            '0 a 30 dias',
            '0 a 2 meses',
            '0 a 6 meses',
            '0 a 1 ano',
            '0 a 5 anos',
            '2 a 6 meses',
            '6 a 12 meses',
            'Desativado',
          ),
        },
        {
          key: 'ElecShut',
          name: 'Corte de eletricidade',
          help: 'Quando a eletricidade do mundo acaba.',
          kind: 'enum',
          value: '14 dias a 2 meses',
          default: '14 a 30 dias',
          choices: choices(
            'Instantâneo',
            '14 a 30 dias',
            '14 dias a 2 meses',
            '14 dias a 6 meses',
            '14 dias a 1 ano',
            '14 dias a 5 anos',
            'Desativado',
          ),
        },
        {
          key: 'GeneratorSpawning',
          name: 'Geradores pelo mapa',
          help: 'Chance de encontrar geradores espalhados pelo mundo.',
          kind: 'enum',
          value: 'Normal',
          default: 'Rara',
          choices: choices(
            'Nenhum (não recomendado)',
            'Absurdamente rara',
            'Extremamente rara',
            'Rara',
            'Normal',
            'Comum',
            'Abundante',
          ),
        },
      ],
    },
  ],
  loot: [
    {
      settings: [
        {
          key: 'RollsMultiplier',
          name: 'Multiplicador de sorteios de loot',
          help: 'Quantas vezes o jogo tenta gerar itens em cada recipiente.',
          kind: 'float',
          value: '1,00',
          default: '1,00',
          min: 0.1,
          max: 100,
          unit: '×',
          caution: true,
        },
        {
          key: 'LootItemRemovalList',
          name: 'Itens fora do loot comum',
          help: 'Tipos de item que nunca aparecem em recipientes. Separe por vírgula.',
          kind: 'text',
          value: '',
          default: '',
          placeholder: 'Base.Katana, Base.Shotgun',
          hint: 'Lista separada por vírgula',
        },
        {
          key: 'FoodLootNew',
          name: 'Comida',
          help: 'Quanta comida aparece em casas, mercados e restaurantes.',
          kind: 'enum',
          value: 'Normal',
          default: 'Normal',
          choices: choices(
            'Absurdamente rara',
            'Extremamente rara',
            'Rara',
            'Normal',
            'Comum',
            'Abundante',
          ),
        },
      ],
    },
  ],
  xp: [
    {
      settings: [
        {
          key: 'XpMultiplier',
          name: 'Multiplicador de XP',
          help: 'Acelera ou desacelera o ganho de experiência em todas as habilidades.',
          kind: 'float',
          value: '2,00',
          default: '1,00',
          min: 0.001,
          max: 1000,
          unit: '×',
        },
      ],
    },
  ],
  character: [
    {
      settings: [
        {
          key: 'CharacterFreePoints',
          name: 'Pontos extras na criação',
          help: 'Pontos a mais para escolher traços ao criar o personagem.',
          kind: 'int',
          value: '0',
          default: '0',
          min: -100,
          max: 100,
          unit: 'pontos',
        },
        {
          key: 'StarterKit',
          name: 'Kit inicial',
          help: 'Personagens novos começam com uma mochila e alguns itens básicos.',
          kind: 'bool',
          value: false,
          default: false,
        },
      ],
    },
  ],
  combat: [
    {
      settings: [
        {
          key: 'FireSpread',
          name: 'Fogo se espalha',
          help: 'O fogo passa de um objeto para outro e pode queimar casas inteiras.',
          kind: 'bool',
          value: true,
          default: true,
        },
      ],
    },
  ],
  vehicles: [
    {
      settings: [
        {
          key: 'InitialGas',
          name: 'Combustível dos veículos',
          help: 'Quanto combustível os carros encontrados no mapa já têm.',
          kind: 'enum',
          value: 'Normal',
          default: 'Baixo',
          choices: choices('Muito baixo', 'Baixo', 'Normal', 'Alto', 'Muito alto', 'Cheio'),
        },
        {
          key: 'CarSpawnRate',
          name: 'Quantidade de veículos',
          help: 'Quantos carros aparecem estacionados e abandonados.',
          kind: 'enum',
          value: 'Baixa',
          default: 'Normal',
          choices: choices('Nenhuma', 'Muito baixa', 'Baixa', 'Normal', 'Alta'),
        },
      ],
    },
  ],
  building: [
    {
      settings: [
        {
          key: 'AllowExteriorGenerator',
          name: 'Gerador do lado de fora',
          help: 'Um gerador do lado de fora da casa também alimenta o interior.',
          kind: 'bool',
          value: true,
          default: true,
        },
      ],
    },
  ],
  'meta-events': [
    {
      settings: [
        {
          key: 'Helicopter',
          name: 'Frequência do helicóptero',
          help: 'Quantas vezes o helicóptero passa, atraindo zumbis pelo caminho.',
          kind: 'enum',
          value: 'Nunca',
          default: 'Uma vez',
          choices: choices('Nunca', 'Uma vez', 'Às vezes', 'Frequente'),
        },
        {
          key: 'LockedHouses',
          name: 'Casas trancadas',
          help: 'Quão frequente as portas das casas estão trancadas.',
          kind: 'enum',
          value: 'Às vezes',
          default: 'Muito frequente',
          choices: FREQUENCY,
        },
        {
          key: 'VehicleStoryChance',
          name: 'Cenas de estrada',
          help: 'Cenas montadas nas estradas, como bloqueios policiais e acidentes.',
          kind: 'enum',
          value: 'Às vezes',
          default: 'Rara',
          choices: FREQUENCY,
        },
      ],
    },
  ],
  'world-map': [
    {
      settings: [
        {
          key: 'Map',
          name: 'Mapas carregados',
          help: 'Mapas usados pelo mundo, em ordem. Mudar exige recomeçar o mundo.',
          kind: 'text',
          value: 'Muldraugh, KY;map_distanciado',
          default: 'Muldraugh, KY',
          hint: 'Separados por ponto e vírgula',
          caution: true,
        },
      ],
    },
  ],
  mods: [
    {
      name: 'Fast Reading',
      abbr: 'FR',
      workshopId: '2850935956',
      settings: [
        {
          key: 'FastReading.SpeedMultiplier',
          name: 'SpeedMultiplier',
          kind: 'float',
          value: '3,00',
          default: '3,00',
          min: 1,
          max: 10,
          unit: '×',
        },
      ],
    },
    {
      name: 'Skill Recovery Journal',
      abbr: 'SR',
      workshopId: '2503622437',
      settings: [
        {
          key: 'SkillRecoveryJournal.RecoveryPercentage',
          name: 'Porcentagem recuperada',
          help: 'Quanto da experiência perdida o diário devolve ao novo personagem.',
          kind: 'int',
          value: '100',
          default: '100',
          min: 0,
          max: 100,
          unit: '%',
        },
      ],
    },
    {
      name: "'69 Ford Mustang",
      abbr: '69',
      workshopId: '3402211123',
      settings: [],
      emptyNote: 'As opções aparecem depois que o jogo ligar uma vez com este mod.',
    },
  ],
  system: [
    {
      settings: [
        {
          key: 'VERSION',
          name: 'Versão do arquivo',
          help: 'Número que o jogo usa para ler este arquivo. Mudar quebraria a leitura.',
          kind: 'locked',
          value: '6',
          default: '6',
        },
        {
          key: 'WorldSeed',
          name: 'Semente do mundo',
          help: 'Define como o mapa foi gerado na criação do mundo.',
          kind: 'locked',
          value: '1984-0711-KY',
          default: '',
        },
      ],
    },
  ],
};

export function sampleCategories(): WorldCategory[] {
  return WORLD_CATEGORIES.map((info) => ({
    ...info,
    groups: SETTINGS_BY_CATEGORY[info.id] ?? [],
  }));
}

export const SAMPLE_ADMINISTRATORS = ['Ray', 'Jack'];

// Jack saved the night length after this person opened the page.
export const SAMPLE_CONFLICT: WorldConflict = {
  key: 'NightLength',
  author: JACK,
  value: 'Longa',
  minutesAgo: 2,
};
