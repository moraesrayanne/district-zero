import type { Author } from '@dz/shared';

// The shape of what the Atividade screen shows. It lives here until the activity API (E10)
// exists; then it moves to @dz/shared as a Zod schema and the sample repository keeps returning it.

export type ActivityKind = 'power' | 'mod' | 'world' | 'backup';

// One option of the author filter: "Todos", each person and "Sistema".
export interface ActivityAuthorOption {
  value: string;
  label: string;
}

export interface ActivityDiffLine {
  name: string;
  before: string;
  after: string;
}

export interface ActivityEntry {
  id: string;
  // Already in the viewer's time zone ("20:41").
  time: string;
  author: Author;
  kind: ActivityKind;
  // A backup that did not finish: the kind badge turns red.
  failed?: boolean;
  // What happened, after the author's name ("ligou o servidor").
  text: string;
  detail?: string;
  diff?: ActivityDiffLine[];
}

export interface ActivityDay {
  // "Hoje · sexta, 05 dez": the server writes it, in the viewer's time zone.
  label: string;
  entries: ActivityEntry[];
}

export interface ActivityFilter {
  // "all", "system" or the id of a person (as text).
  author: string;
  // No kind picked means every kind.
  kinds: ActivityKind[];
}

export interface ActivityView {
  authors: ActivityAuthorOption[];
  days: ActivityDay[];
  // How many entries exist before the filters: zero is "Nenhuma atividade ainda".
  total: number;
}
