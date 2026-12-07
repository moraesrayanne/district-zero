export const STATE_TONES = ['on', 'off', 'busy', 'failed'] as const;

export type StateTone = (typeof STATE_TONES)[number];
