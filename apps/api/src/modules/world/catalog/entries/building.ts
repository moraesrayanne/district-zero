import { type CatalogEntry } from '../types';

export const buildingEntries: readonly CatalogEntry[] = [
  {
    key: 'ConstructionBonusPoints',
    category: 'building',
    name: 'Resistência das construções',
    help: 'Dá pontos de vida extras às construções do jogador, para elas resistirem mais ao dano dos zumbis.',
    labels: {
      1: 'Muito baixa',
      2: 'Baixa',
      3: 'Normal',
      4: 'Alta',
      5: 'Muito alta',
    },
  },
  {
    key: 'FireSpread',
    category: 'building',
    name: 'Propagação do fogo',
    help: 'Se os incêndios se espalham quando começam.',
  },
  {
    key: 'PlaceDirtAboveground',
    category: 'building',
    name: 'Terra acima do solo',
    help: 'Se ligada, é possível colocar terra e cultivar em outros níveis além do térreo; mudar isso pode causar problemas de desempenho.',
  },
  {
    key: 'MaximumFireFuelHours',
    category: 'building',
    name: 'Combustível máximo do fogo',
    help: 'O máximo de horas de combustível que pode ser colocado numa fogueira, fogão a lenha etc.',
    unit: 'horas',
  },
];
