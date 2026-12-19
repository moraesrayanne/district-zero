import { CheckIcon, ErrorMarkIcon } from '@/shared/ui/icons';
import { ListField } from '@/shared/ui/ListField';

interface ModIdsFieldProps {
  values: readonly string[];
  onChange: (values: string[]) => void;
  // How many Mod IDs the page of the Workshop had; 0 starts the field empty with a note.
  detected: number;
  error?: string;
}

// The Mod IDs that go to the server, as the person confirms them: the ones found on the page are
// the start, and each can be edited, added or removed.
export function ModIdsField({ values, onChange, detected, error }: ModIdsFieldProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <ListField label="Mod IDs" values={values} onChange={onChange} />
      {error ? (
        <p
          role="alert"
          className="flex items-start gap-1.5 text-[12.5px] font-medium text-state-fault-fg"
        >
          <ErrorMarkIcon size={13} className="mt-0.5 flex-none" />
          {error}
        </p>
      ) : detected === 0 ? (
        <p className="text-[12.5px] text-text-muted">
          Não encontramos o Mod ID na página do mod. Confira na página e digite.
        </p>
      ) : (
        <p className="flex items-center gap-1.5 text-[12.5px] text-text-muted">
          <CheckIcon />
          {detected === 1 ? '1 Mod ID detectado' : `${detected} Mod IDs detectados`} na página da
          Workshop. Edite se precisar.
        </p>
      )}
    </div>
  );
}
