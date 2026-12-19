// A mod that has options in the SandboxVars.lua: the table the game writes for it, how to call it
// and its page in the Workshop. Written by hand from the file the server wrote once with the mod,
// never read from the Steam. The table is NOT assumed to be the Mod ID: it is what the file says.
export interface ModTable {
  table: string;
  name: string;
  // Two letters for the tile beside the name.
  abbr: string;
  workshopId: string;
}

// The six mods of the PRD (6.4): FastReading, SkillRecoveryJournal, PropaneRefuel, DAMN, ISIL and
// RVAddon. Each one is added here with its real table and Workshop ID, together with its options
// in `entries/mods.ts`.
export const MOD_TABLES: readonly ModTable[] = [];
