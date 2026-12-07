import { configureAxe } from 'vitest-axe';

// jsdom computes no colors, so the contrast rule can only produce noise; theme.test.ts covers the
// token pairs. "region" is a whole-page rule: a lone component is never inside a landmark.
export const axe = configureAxe({
  rules: { 'color-contrast': { enabled: false }, region: { enabled: false } },
});
