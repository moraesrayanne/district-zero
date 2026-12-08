import { createCliContext } from './cli/context';
import { CliError } from './cli/command';
import { COMMANDS } from './cli/commands';
import { createStreamOutput } from './cli/output';
import { createTerminalPrompter } from './cli/prompt';
import { runCli } from './cli/run';
import { loadProcessConfig } from './platform/config';
import pkg from '../package.json' with { type: 'json' };

const output = createStreamOutput(process.stdout, process.stderr);
const prompt = createTerminalPrompter(process.stdin, process.stderr);

const exitCode = await runCli(process.argv.slice(2), {
  commands: COMMANDS,
  output,
  open({ logLevel }) {
    const result = loadProcessConfig();
    if (!result.ok) {
      const lines = result.problems.map((problem) => `  - ${problem}`);
      throw new CliError(`Configuração inválida:\n${lines.join('\n')}`);
    }
    return createCliContext(
      { ...result.config, logLevel },
      {
        output,
        prompt,
        version: pkg.version,
        logDestination: process.stderr,
        warnings: result.warnings,
      },
    );
  },
});

// exitCode, not process.exit: the streams flush and the process ends by itself.
process.exitCode = exitCode;
