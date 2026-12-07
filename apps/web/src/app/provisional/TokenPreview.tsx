const SURFACES = [
  { name: 'surface-0', className: 'bg-surface-0' },
  { name: 'surface-1', className: 'bg-surface-1' },
  { name: 'surface-2', className: 'bg-surface-2' },
  { name: 'surface-3', className: 'bg-surface-3' },
];

const STATES = [
  { name: 'state-on', label: 'Ligado', className: 'text-state-on' },
  { name: 'state-off', label: 'Desligado', className: 'text-state-off' },
  { name: 'state-busy', label: 'Atualizando', className: 'text-state-busy' },
  { name: 'state-failed', label: 'Falhou ao ligar', className: 'text-state-failed' },
  { name: 'mark-changed', label: 'Alterado', className: 'text-mark-changed' },
];

export function TokenPreview() {
  return (
    <section aria-labelledby="tokens-title" className="space-y-card">
      <h2 id="tokens-title" className="text-lg font-semibold">
        Tokens do design
      </h2>
      <p className="text-text-2">
        Valores provisórios, a conferir contra a página &quot;Specs React + TS&quot;.
      </p>

      <ul className="grid grid-cols-2 gap-card sm:grid-cols-4">
        {SURFACES.map((surface) => (
          <li key={surface.name} className="space-y-2">
            <div aria-hidden className={`h-12 rounded-md border ${surface.className}`} />
            <code className="font-mono text-sm text-text-2">{surface.name}</code>
          </li>
        ))}
      </ul>

      <ul className="grid grid-cols-2 gap-card sm:grid-cols-3">
        {STATES.map((state) => (
          <li
            key={state.name}
            className="flex items-center gap-2 rounded-md border bg-surface-1 p-card"
          >
            <span aria-hidden className={`size-2 rounded-full bg-current ${state.className}`} />
            <span className={state.className}>{state.label}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
