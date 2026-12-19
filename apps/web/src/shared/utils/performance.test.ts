import { afterEach, describe, expect, it } from 'vitest';

import { markPanelReady, PANEL_READY_MARK } from './performance';

afterEach(() => {
  performance.clearMarks(PANEL_READY_MARK);
});

describe('markPanelReady', () => {
  it('marks the moment once, however many times it is called', () => {
    markPanelReady();
    markPanelReady();

    expect(performance.getEntriesByName(PANEL_READY_MARK)).toHaveLength(1);
  });
});
