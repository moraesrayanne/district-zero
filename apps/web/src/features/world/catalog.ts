// The 15 categories of the game's file, in the order of the design. The names and counts are
// part of the product (the catalog of the 330 options), so the menu of categories is there even
// while the values are still loading.
export interface CategoryInfo {
  id: string;
  name: string;
  count: number;
  note?: string;
}

export const WORLD_CATEGORIES: readonly CategoryInfo[] = [
  { id: 'zombie-population', name: 'População de zumbis', count: 18 },
  { id: 'zombie-behavior', name: 'Zumbis (comportamento)', count: 24 },
  { id: 'time', name: 'Tempo e calendário', count: 14 },
  { id: 'nature', name: 'Clima e natureza', count: 22 },
  { id: 'utilities', name: 'Eletricidade e água', count: 8 },
  { id: 'loot', name: 'Loot', count: 41 },
  { id: 'xp', name: 'XP e progressão', count: 16 },
  { id: 'character', name: 'Personagem e sobrevivência', count: 38 },
  { id: 'combat', name: 'Combate', count: 21 },
  { id: 'vehicles', name: 'Veículos', count: 19 },
  { id: 'building', name: 'Construção', count: 17 },
  { id: 'meta-events', name: 'Metaeventos e mundo', count: 23 },
  { id: 'world-map', name: 'Mundo e mapa', count: 27 },
  { id: 'mods', name: 'Mods', count: 31, note: 'Um grupo por mod instalado' },
  {
    id: 'system',
    name: 'Sistema (somente leitura)',
    count: 11,
    note: 'Controlado pelo jogo. Mostrado para consulta.',
  },
];

export const WORLD_OPTION_COUNT = WORLD_CATEGORIES.reduce((sum, { count }) => sum + count, 0);
