import type { WorkshopItemSummary } from '@dz/shared';
import { useIsOperator } from '@/features/auth';
import { CheckIcon, ClockIcon, ExternalLinkIcon } from '@/shared/ui/icons';
import { Button } from '@/shared/ui/primitives/button';
import { formatRelative } from '@/shared/utils/datetime';
import { formatNumber } from '@/shared/utils/number';

import { steamItemUrl } from '../utils/steam';

import { ModImage } from './ModImage';

// What the server says about the mod, when it is already there.
export type InstalledState = 'installed' | 'pending_install';

interface WorkshopResultCardProps {
  item: WorkshopItemSummary;
  installed: InstalledState | null;
  onInstall: (workshopId: string) => void;
  // The card opens the details of the mod.
  onOpen: (item: WorkshopItemSummary) => void;
}

const MAX_TAGS = 3;

function InstallAction({ item, installed, onInstall }: WorkshopResultCardProps) {
  const readOnly = useIsOperator();

  // The button stays where it was, unavailable, and says why: icon and text, never only color.
  if (installed) {
    const pending = installed === 'pending_install';
    return (
      <Button
        size="sm"
        variant="secondary"
        aria-disabled
        aria-label={`${item.title}: ${pending ? 'instalação pendente' : 'já instalado'}`}
        iconStart={pending ? <ClockIcon size={12} /> : <CheckIcon />}
        className="cursor-default rounded-sm px-2.5 py-1.5 text-[12.5px] text-text-soft"
      >
        {pending ? 'Instalação pendente' : 'Instalado'}
      </Button>
    );
  }

  // The Operador only looks at the Workshop: installing is the Administrador's.
  if (readOnly) return null;

  return (
    <Button
      size="sm"
      aria-label={`Instalar ${item.title}`}
      className="rounded-sm px-3 py-1.5 text-[12.5px]"
      onClick={() => {
        onInstall(item.workshopId);
      }}
    >
      Instalar
    </Button>
  );
}

export function WorkshopResultCard(props: WorkshopResultCardProps) {
  const { item } = props;
  const url = steamItemUrl(item.workshopId);

  return (
    <article className="relative flex h-full flex-col overflow-hidden rounded-lg border border-border bg-surface-2 hover:border-border-hover">
      <ModImage
        title={item.title}
        previewUrl={item.previewUrl}
        className="border-b border-border"
      />
      <div className="flex flex-1 flex-col gap-1.5 px-3.5 py-3">
        <h2 className="text-sm leading-[1.3] font-semibold">
          {/* The button reaches the whole card, so a click anywhere opens the details; the
              actions below sit above it. */}
          <button
            type="button"
            onClick={() => {
              props.onOpen(item);
            }}
            className="cursor-pointer text-left outline-none after:absolute after:inset-0 after:rounded-lg after:content-[''] focus-visible:shadow-none focus-visible:after:[box-shadow:var(--dz-focus-ring)]"
          >
            {item.title}
          </button>
        </h2>
        <p className="text-xs text-text-muted">
          {formatNumber(item.subscriptions, 0)} inscritos · atualizado{' '}
          {formatRelative(item.updatedAt)}
        </p>
        {item.tags.length > 0 && (
          <ul aria-label="Marcadores" className="flex flex-wrap gap-1">
            {item.tags.slice(0, MAX_TAGS).map((tag) => (
              <li
                key={tag}
                className="rounded-[5px] bg-surface-3 px-1.5 py-px text-[11px] text-text-soft"
              >
                {tag}
              </li>
            ))}
          </ul>
        )}
        <p className="line-clamp-2 text-[12.5px] leading-[1.45] text-text-dim">
          {item.shortDescription}
        </p>
        <div className="relative z-10 mt-auto flex items-center gap-2 pt-2">
          <InstallAction {...props} />
          {url && (
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Abrir ${item.title} na Steam, em outra aba`}
              className="ml-auto flex items-center gap-[5px] rounded-xs text-[12.5px] font-medium text-text-muted no-underline hover:text-text"
            >
              Steam
              <ExternalLinkIcon />
            </a>
          )}
        </div>
      </div>
    </article>
  );
}
