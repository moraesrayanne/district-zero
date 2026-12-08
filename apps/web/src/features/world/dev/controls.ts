import type { Edits } from '../logic';

// What the development picker can do to the Mundo screen: the state that lives in the page itself
// (what was typed, the dialog, the filters), as opposed to the sample server.
export interface WorldControls {
  setEdits: (edits: Edits) => void;
  setReviewOpen: (open: boolean) => void;
  setQuery: (query: string) => void;
  setOnlyChanged: (on: boolean) => void;
  clearConflictChoices: () => void;
  goToCategory: (id: string) => void;
}
