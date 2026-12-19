import { type CatalogEntry } from '../types';

export const worldMapEntries: readonly CatalogEntry[] = [
  {
    key: 'Alarm',
    category: 'world-map',
    name: 'Alarmes de casas',
    help: 'Quão provável é o jogador ativar o alarme de uma casa ao invadir uma casa nova.',
    labels: {
      1: 'Nunca',
      2: 'Extremamente rara',
      3: 'Rara',
      4: 'Às vezes',
      5: 'Frequente',
      6: 'Muito frequente',
    },
  },
  {
    key: 'LockedHouses',
    category: 'world-map',
    name: 'Casas trancadas',
    help: 'Com que frequência as portas de casas e prédios estão trancadas quando são descobertas.',
    labels: {
      1: 'Nunca',
      2: 'Extremamente rara',
      3: 'Rara',
      4: 'Às vezes',
      5: 'Frequente',
      6: 'Muito frequente',
    },
  },
  {
    key: 'Basement.SpawnFrequency',
    category: 'world-map',
    name: 'Porões',
    help: 'Com que frequência os porões aparecem em locais aleatórios.',
    list: 'frequency',
  },
  {
    key: 'Map.AllowMiniMap',
    category: 'world-map',
    name: 'Minimapa',
    help: 'Se ligada, uma janela de minimapa fica disponível.',
  },
  {
    key: 'Map.AllowWorldMap',
    category: 'world-map',
    name: 'Mapa do mundo',
    help: 'Se ligada, o mapa do mundo pode ser acessado.',
  },
  {
    key: 'Map.MapAllKnown',
    category: 'world-map',
    name: 'Mapa já revelado',
    help: 'Se ligada, o mapa do mundo já começa totalmente preenchido ao iniciar o jogo.',
  },
  {
    key: 'Map.MapNeedsLight',
    category: 'world-map',
    name: 'Mapas precisam de luz',
    help: 'Se ligada, os mapas só podem ser lidos se houver uma fonte de luz.',
  },
];
