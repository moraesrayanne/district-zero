import { type WorldCategoryId } from '@dz/shared';

export interface CatalogCategory {
  id: WorldCategoryId;
  name: string;
  // The line under the name of the category on the screen.
  note?: string;
  // How many options the category has: the count of the design (screen Mundo). The tasks that
  // write the texts of a category (E12-08 to E12-11, E12-23) confirm it with the real file and
  // fix the number here when it differs; the Mods category will be bigger (the spike counted 60
  // options in the six mods).
  expectedCount: number;
}

// In the order of the screen, which is the order of WORLD_CATEGORY_IDS.
export const CATEGORIES: readonly CatalogCategory[] = [
  { id: 'zombie-population', name: 'População de zumbis', expectedCount: 18 },
  { id: 'zombie-behavior', name: 'Zumbis (comportamento)', expectedCount: 24 },
  { id: 'time', name: 'Tempo e calendário', expectedCount: 14 },
  { id: 'nature', name: 'Clima e natureza', expectedCount: 22 },
  { id: 'utilities', name: 'Eletricidade e água', expectedCount: 8 },
  { id: 'loot', name: 'Loot', expectedCount: 41 },
  { id: 'xp', name: 'XP e progressão', expectedCount: 16 },
  { id: 'character', name: 'Personagem e sobrevivência', expectedCount: 38 },
  { id: 'combat', name: 'Combate', expectedCount: 21 },
  { id: 'vehicles', name: 'Veículos', expectedCount: 19 },
  { id: 'building', name: 'Construção', expectedCount: 17 },
  { id: 'meta-events', name: 'Metaeventos e mundo', expectedCount: 23 },
  { id: 'world-map', name: 'Mundo e mapa', expectedCount: 27 },
  { id: 'mods', name: 'Mods', note: 'Um grupo por mod instalado', expectedCount: 31 },
  {
    id: 'system',
    name: 'Sistema (somente leitura)',
    note: 'Controlado pelo jogo. Mostrado para consulta.',
    expectedCount: 11,
  },
];

export const categoryOf = (id: WorldCategoryId): CatalogCategory | undefined =>
  CATEGORIES.find((category) => category.id === id);
