import { fileURLToPath } from 'node:url';

// The folder of the Workshop of the tests: synthetic items with the structure of the real ones
// (see test/fixtures/README.md).
export const WORKSHOP_FIXTURES = fileURLToPath(new URL('./fixtures/workshop', import.meta.url));
