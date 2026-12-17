const formatter = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

// "20:14:01", in the time of Brasilia.
export function formatLogTime(at: string): string {
  const date = new Date(at);
  return Number.isNaN(date.getTime()) ? '—' : formatter.format(date);
}

export const LEVEL_LABEL = { info: 'INFO', warn: 'WARN', error: 'ERROR' } as const;
