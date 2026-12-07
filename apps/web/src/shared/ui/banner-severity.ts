export const BANNER_SEVERITIES = ['info', 'warning', 'error'] as const;

export type BannerSeverity = (typeof BANNER_SEVERITIES)[number];
