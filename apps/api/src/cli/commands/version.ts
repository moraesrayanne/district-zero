import { listAppliedMigrations } from '../../platform/db';
import { type Command } from '../command';

export const versionCommand: Command = {
  name: 'version',
  summary: 'Mostra a versão da API e a última migração aplicada ao banco.',
  run({ db, output, version }) {
    const last = listAppliedMigrations(db.$client).at(-1);
    output.line(`Versão da API: ${version}`);
    output.line(`Última migração aplicada: ${last ?? 'nenhuma'}`);
  },
};
