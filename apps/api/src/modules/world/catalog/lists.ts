// The lists of the game that repeat: an entry picks one by name instead of writing the same seven
// labels again. The key is the number that goes to the file.
//
// The gender follows the option, as the Specs ask ("Nenhum" for a masculine option such as the
// Gerador, "Nenhuma" for a feminine one such as a População), so the quantity has a list for each.
// An option whose list does not fit any of these brings its own `labels`.

export const COMMON_LISTS = {
  // How often something happens (basements, events): the list of the game with "Never" to "Always".
  frequency: {
    1: 'Nunca',
    2: 'Extremamente rara',
    3: 'Rara',
    4: 'Às vezes',
    5: 'Frequente',
    6: 'Muito frequente',
    7: 'Sempre',
  },
  // How much of something there is, for a masculine option (Gerador, Combustível, Loot).
  quantityMasculine: {
    1: 'Nenhum',
    2: 'Muito baixo',
    3: 'Baixo',
    4: 'Normal',
    5: 'Alto',
    6: 'Muito alto',
  },
  // The same for a feminine option (População, Quantidade, Chance).
  quantityFeminine: {
    1: 'Nenhuma',
    2: 'Muito baixa',
    3: 'Baixa',
    4: 'Normal',
    5: 'Alta',
    6: 'Muito alta',
  },
} as const satisfies Record<string, Record<number, string>>;

export type CommonListName = keyof typeof COMMON_LISTS;

export const COMMON_LIST_NAMES = Object.keys(COMMON_LISTS) as CommonListName[];

// A yes-or-no option is a `true` or `false` in the file, not a number.
export const YES_NO = { true: 'Sim', false: 'Não' } as const;
