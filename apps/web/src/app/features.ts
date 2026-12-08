// The screens that exist in the front but are outside the first version (login and power
// control). Each one has its own line below, so it opens on its own when its API is connected.
export type GatedScreen = 'mods' | 'world' | 'activity' | 'account' | 'backups' | 'log';

// Production never sets VITE_SAMPLE_SCREENS (vite.config.ts pins it to "false" in the build),
// so the screens stay closed; `yarn dev` opens them with sample data (.env.development).
function sampleScreensOn(): boolean {
  return import.meta.env.VITE_SAMPLE_SCREENS === 'true';
}

export function isScreenOpen(screen: GatedScreen): boolean {
  const open: Record<GatedScreen, boolean> = {
    // Once the API of a screen is connected: set its line to true and delete its sample data.
    mods: sampleScreensOn(),
    world: sampleScreensOn(),
    activity: sampleScreensOn(),
    account: sampleScreensOn(),
    backups: sampleScreensOn(),
    log: sampleScreensOn(),
  };
  return open[screen];
}
