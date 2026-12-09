import type { WorkshopItemSummary } from '@dz/shared';
import { useState } from 'react';

import { CheckIcon, ClockIcon, ExternalLinkIcon } from '@/shared/ui/icons';
import { Button } from '@/shared/ui/primitives/button';
import { formatRelative } from '@/shared/utils/datetime';
import { formatNumber } from '@/shared/utils/number';

import { abbreviation, steamItemUrl } from '../utils/steam';

// What the server says about the mod, when it is already there.
export type InstalledState = 'installed' | 'pending_install';

interface WorkshopResultCardProps {
  item: WorkshopItemSummary;
  installed: InstalledState | null;
  onInstall: (workshopId: string) => void;
}

const MAX_TAGS = 3;

function Image({ item }: { item: WorkshopItemSummary }) {
  const [failed, setFailed] = useState(false);
  const frame = 'aspect-video w-full border-b border-border';
  if (!item.previewUrl || failed) {
    return (
      <div
        aria-hidden
        className={`${frame} grid place-items-center bg-[repeating-linear-gradient(-45deg,var(--dz-hover)_0_8px,var(--dz-hatch-card)_8px_16px)] font-mono text-xl font-semibold text-text-subtle`}
      >
        {abbreviation(item.title)}
      </div>
    );
  }

  return (
    <img
      src={item.previewUrl}
      alt={item.title}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => {
        setFailed(true);
      }}
      className={`${frame} bg-surface-3 object-cover`}
    />
  );
}

function InstallAction({ item, installed, onInstall }: WorkshopResultCardProps) {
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
    <article className="flex h-full flex-col overflow-hidden rounded-lg border border-border bg-surface-2">
      <Image item={item} />
      <div className="flex flex-1 flex-col gap-1.5 px-3.5 py-3">
        <h2 className="text-sm leading-[1.3] font-semibold">{item.title}</h2>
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
        <div className="mt-auto flex items-center gap-2 pt-2">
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
