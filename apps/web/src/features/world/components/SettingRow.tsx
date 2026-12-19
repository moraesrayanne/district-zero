import { LinkIcon, LockIcon, OctagonIcon, RestoreIcon, SwapIcon } from '@/shared/ui/icons';
import { authorName } from '@/shared/utils/author';
import { cn } from '@/shared/utils/cn';
import { formatRelative } from '@/shared/utils/datetime';

import { formatValue, isChanged } from '../logic';
import type { SettingValue, WorldConflict, WorldSetting } from '../types';

import { SettingControl } from './SettingControl';

interface SettingRowProps {
  setting: WorldSetting;
  value: SettingValue;
  // The value saved on the server, to tell "Alterado agora" from "Alterado".
  saved: SettingValue;
  // Another administrator saved this option after the page opened; not yet decided.
  conflict?: WorldConflict;
  // The value follows another option the person just changed (the population and its multiplier).
  autoLinked: boolean;
  // What the server said is wrong with the value; it goes away when the person edits the option.
  serverError?: string;
  // The Operador reads the options: no field changes and nothing to restore.
  readOnly?: boolean;
  onChange: (value: SettingValue) => void;
  onRestore: () => void;
}

const NOTE =
  'mt-1.5 flex w-max max-w-full items-center gap-1.5 rounded-[6px] px-[9px] py-[5px] text-[12.5px]';

// One option of the game (DZ Mundo, SettingRow): its name and help on the left, the field in the
// middle and "Restaurar" on the right. "Alterado" is a blue dot plus text, "não recomendado" a
// neutral octagon, "somente leitura" a lock plus the hatched field.
export function SettingRow({
  setting,
  value,
  saved,
  conflict,
  autoLinked,
  serverError,
  readOnly = false,
  onChange,
  onRestore,
}: SettingRowProps) {
  const changed = isChanged(setting, value);
  const locked = setting.kind === 'locked';
  const editedNow = String(value) !== String(saved);
  const link =
    autoLinked && setting.drivenBy
      ? `Ajustado automaticamente por ${setting.drivenBy.name}.`
      : setting.link;
  const changedLabel = editedNow
    ? 'Alterado agora'
    : setting.modifiedBy
      ? `Alterado por ${authorName(setting.modifiedBy)}`
      : 'Alterado';

  return (
    <div
      data-setting={setting.key}
      className={cn(
        'grid grid-cols-[minmax(0,1fr)_280px_104px] items-center gap-5 border-b border-hover py-4 [[data-density=compact]_&]:py-2.5',
        editedNow &&
          'bg-[linear-gradient(90deg,color-mix(in_srgb,var(--dz-mark-changed)_5%,transparent),transparent_60%)]',
      )}
    >
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          {changed && (
            <span aria-hidden className="size-[7px] flex-none rounded-full bg-mark-changed" />
          )}
          {locked && <LockIcon className="text-mark-locked" />}
          <span className="text-sm font-semibold">{setting.name}</span>
          {changed && (
            <span className="text-[11.5px] font-medium text-mark-changed-fg">{changedLabel}</span>
          )}
          {locked && (
            <span className="text-[11.5px] font-medium text-mark-locked">
              Somente leitura{setting.readOnlyReason ? ` · ${setting.readOnlyReason}` : ''}
            </span>
          )}
          {setting.pending && (
            <span className="rounded-pill border border-mark-changed px-2 py-0.5 text-[11.5px] font-medium text-pending-action">
              pendente · {authorName(setting.pending.author)}
            </span>
          )}
          {setting.caution && (
            <span className="inline-flex items-center gap-[5px] rounded-pill border border-border-hover px-2 py-0.5 text-[11.5px] font-medium text-mark-caution">
              <OctagonIcon />
              Não recomendado mudar
            </span>
          )}
        </div>
        {setting.help ? (
          <p
            className={cn(
              'mt-[3px] text-[13px] leading-normal text-pretty text-text-muted',
              setting.undescribed && 'text-[12.5px] text-text-faint italic',
            )}
          >
            {setting.help}
          </p>
        ) : (
          <p className="mt-[3px] text-[12.5px] leading-normal text-text-muted italic">
            O mod não traz descrição para esta opção. Confira a página dele na Workshop.
          </p>
        )}
        <p className="mt-1 font-mono text-[11.5px] text-text-faint">
          {setting.key}
          {!locked &&
            setting.default !== undefined &&
            ` · padrão: ${formatValue(setting, setting.default) || 'vazio'}`}
          {!changed && setting.modifiedBy && ` · ${authorName(setting.modifiedBy)} alterou`}
        </p>
        {link && (
          <p className={cn(NOTE, 'border border-divider bg-surface-sunken text-text-soft')}>
            <LinkIcon className="text-text-muted" />
            {link}
          </p>
        )}
        {conflict && (
          <p
            className={cn(
              NOTE,
              'rounded-sm border border-mark-changed bg-mark-changed-bg text-pending-action',
            )}
          >
            <SwapIcon size={12} />
            {authorName(conflict.author)} já alterou esta opção para &quot;{conflict.value}&quot;{' '}
            {formatRelative(conflict.at)}. Você decide na revisão.
          </p>
        )}
      </div>
      <SettingControl
        setting={setting}
        value={value}
        serverError={serverError}
        disabled={readOnly}
        onChange={onChange}
      />
      <div className="justify-self-end">
        {changed && !locked && !readOnly && (
          <button
            type="button"
            title="Restaurar padrão"
            aria-label={`Restaurar padrão de ${setting.name}`}
            onClick={onRestore}
            className="flex cursor-pointer items-center gap-1.5 rounded-sm px-2 py-1.5 text-[12.5px] font-medium text-text-soft hover:bg-surface-3"
          >
            <RestoreIcon />
            Restaurar
          </button>
        )}
      </div>
    </div>
  );
}
