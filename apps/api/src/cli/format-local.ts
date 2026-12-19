const TIME_ZONE = 'America/Sao_Paulo';

// "10/12/2026 14:30" in the time zone of the dashboard, whatever the one of the container is.
export function formatLocal(date: Date): string {
  const parts = new Map(
    new Intl.DateTimeFormat('pt-BR', {
      timeZone: TIME_ZONE,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(date)
      .map(({ type, value }) => [type, value]),
  );
  return `${parts.get('day')}/${parts.get('month')}/${parts.get('year')} ${parts.get('hour')}:${parts.get('minute')}`;
}
