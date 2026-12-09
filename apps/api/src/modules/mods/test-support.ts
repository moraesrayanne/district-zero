import { type ModChanges, type ServerIni, type WorkshopFiles } from './ports';

// What the tests of the Steam side of the module put where the installed list would read: nothing.
export const noInstalledSources: {
  ini: ServerIni;
  workshopFiles: WorkshopFiles;
  changes: ModChanges;
} = {
  ini: { read: () => Promise.resolve('Mods=\nWorkshopItems=\nMap=\n') },
  workshopFiles: { readItem: () => Promise.resolve(null) },
  changes: {
    pending: () => Promise.resolve([]),
    installsOf: () => Promise.resolve(new Map()),
    submit: () => Promise.reject(new Error('no changes in this test')),
    serverIsOff: () => true,
  },
};
