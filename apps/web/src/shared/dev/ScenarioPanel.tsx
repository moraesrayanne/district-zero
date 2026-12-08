// Development only: the marker below is what `yarn test:dist` looks for in the production bundle.
const HEADING = 'Cenário de desenvolvimento';

export interface ScenarioOption {
  id: string;
  label: string;
  // The id in the prancha, so the two can be matched.
  design: string;
}

interface ScenarioPanelProps {
  // What the select is about ("Estado de Backups").
  label: string;
  value: string;
  options: readonly ScenarioOption[];
  onChange: (id: string) => void;
}

// A floating control for the states the clicks of a screen cannot reach. Only the screens'
// development pickers use it, and they only load in development.
export function ScenarioPanel({ label, value, options, onChange }: ScenarioPanelProps) {
  return (
    <aside
      aria-label={HEADING}
      className="fixed right-3 bottom-3 z-40 flex w-[260px] flex-col gap-2 rounded-md border border-border-strong bg-surface-3 p-3 shadow-1"
    >
      <p className="font-mono text-[11px] text-text-muted">{HEADING}</p>
      <label className="flex flex-col gap-1 text-xs text-text-muted">
        {label}
        <select
          value={value}
          onChange={(event) => {
            onChange(event.target.value);
          }}
          className="rounded-sm border border-border-strong bg-surface-1 px-2 py-1 text-xs text-text"
        >
          {options.map(({ id, label: optionLabel, design }) => (
            <option key={id} value={id}>
              {design} · {optionLabel}
            </option>
          ))}
        </select>
      </label>
    </aside>
  );
}
