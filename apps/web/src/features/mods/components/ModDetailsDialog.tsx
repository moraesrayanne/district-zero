import type { InstalledMod, ModWarning, WorkshopItemDetails } from '@dz/shared';
import { useState, type ReactNode } from 'react';

import { useIsOperator } from '@/features/auth';
import { isApiError } from '@/shared/api/errors';
import {
  CloudOffIcon,
  ExternalLinkIcon,
  OctagonIcon,
  OkMarkIcon,
  TriangleMarkIcon,
} from '@/shared/ui/icons';
import { Button } from '@/shared/ui/primitives/button';
import { buttonVariants } from '@/shared/ui/primitives/button-variants';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/primitives/dialog';
import { Skeleton } from '@/shared/ui/primitives/skeleton';
import { formatRelative } from '@/shared/utils/datetime';
import { formatNumber } from '@/shared/utils/number';

import { useWorkshopItem } from '../hooks/useInstallDetails';
import { useInstalledMods } from '../hooks/useInstalledMods';
import { steamItemUrl } from '../utils/steam';
import { describeWarning } from '../utils/warnings';

import { DescriptionText } from './DescriptionText';
import { Chips } from './ModCard';
import { ModImage } from './ModImage';
import { ModStatus } from './ModStatus';

interface ModDetailsDialogProps {
  workshopId: string;
  // What the card already knows, shown while the page of the item is read.
  title: string;
  previewUrl: string | null;
  onClose: () => void;
  // "Instalar": the window of installation opens on top of this one.
  onInstall: (workshopId: string) => void;
}

function problemOf(error: unknown): { steamDown: boolean; text: string } {
  if (isApiError(error) && error.code === 'STEAM_UNAVAILABLE') {
    return {
      steamDown: true,
      text: 'A Steam não respondeu. Os detalhes voltam quando ela responder; o resto do Painel continua funcionando.',
    };
  }
  if (isApiError(error) && error.code === 'WORKSHOP_ITEM_NOT_FOUND') {
    return {
      steamDown: false,
      text: 'Este item não está mais disponível na Workshop (foi removido ou está privado).',
    };
  }
  return { steamDown: false, text: 'Não foi possível ler o item agora. Tente de novo.' };
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-1.5">
      <h3 className="text-[13px] font-medium">{title}</h3>
      {children}
    </section>
  );
}

function ServerState({
  mod,
  position,
  total,
  warnings,
}: {
  mod: InstalledMod;
  position: number;
  total: number;
  warnings: readonly ModWarning[];
}) {
  return (
    <Section title="Situação no servidor">
      <div className="flex flex-col gap-2 rounded-md border border-border bg-surface-1 px-3 py-2.5">
        <ModStatus
          status={mod.status}
          pending={mod.pending}
          updateAvailable={mod.updateAvailable}
        />
        <p className="text-xs text-text-muted">
          Posição na lista de mods: {position} de {total}
        </p>
        <Chips label="Mod IDs" items={mod.modIds} />
        <Chips label="Mapas" items={mod.maps} />
        {warnings.length > 0 && (
          <ul aria-label={`Avisos de ${mod.title}`} className="flex flex-col gap-1">
            {warnings.map((warning) => (
              <li
                key={`${warning.code}-${warning.modId}`}
                className="flex items-start gap-1.5 text-xs leading-normal text-text-soft"
              >
                <TriangleMarkIcon className="mt-0.5 flex-none text-state-transition-fg" />
                {describeWarning(warning)}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Section>
  );
}

function RequiredItems({
  item,
  installedIds,
}: {
  item: WorkshopItemDetails;
  installedIds: ReadonlySet<string>;
}) {
  if (item.requiredItems.length === 0) return null;

  return (
    <Section title="Itens que ele exige">
      <ul className="divide-y divide-border rounded-md border border-border">
        {item.requiredItems.map((entry) => {
          const has = installedIds.has(entry.workshopId);
          return (
            <li key={entry.workshopId} className="flex items-center gap-2.5 px-3 py-2 text-[13px]">
              {has ? <OkMarkIcon size={13} /> : <OctagonIcon size={13} />}
              <span className="min-w-0 flex-1 break-words">
                {entry.title ?? 'Item fora da Workshop'}{' '}
                <span className="font-mono text-xs text-text-muted">{entry.workshopId}</span>
              </span>
              <span className="text-xs font-medium text-text-soft">
                {has ? 'Instalado' : 'Não instalado'}
              </span>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

function DescriptionBlock({
  item,
  onRetry,
}: {
  item: ReturnType<typeof useWorkshopItem>;
  onRetry: () => void;
}) {
  if (item.data) return <DescriptionText raw={item.data.description} />;

  if (item.isError) {
    const { steamDown, text } = problemOf(item.error);
    return (
      <div role="alert" className="flex flex-col items-start gap-2.5 text-[13px] leading-normal">
        <p className="flex items-start gap-2 text-text-soft">
          {steamDown && <CloudOffIcon className="mt-0.5 flex-none" />}
          {text}
        </p>
        <Button size="sm" variant="secondary" loading={item.isFetching} onClick={onRetry}>
          Tentar de novo
        </Button>
      </div>
    );
  }

  return (
    <div role="status" className="flex flex-col gap-2">
      <span className="sr-only">Carregando os detalhes</span>
      <Skeleton className="h-3.5 w-full" />
      <Skeleton className="h-3.5 w-[92%]" />
      <Skeleton className="h-3.5 w-[80%]" />
      <Skeleton className="h-3.5 w-[60%]" />
    </div>
  );
}

// The details of a Workshop item without leaving the Painel: the whole description as plain text,
// what the mod needs and, when it is installed, how it stands on the server. The screen only
// exists on a computer, so it is always a window, as the other windows of the Mods screen.
export function ModDetailsDialog({
  workshopId,
  title,
  previewUrl,
  onClose,
  onInstall,
}: ModDetailsDialogProps) {
  const item = useWorkshopItem(workshopId);
  const installed = useInstalledMods();
  const readOnly = useIsOperator();
  // Radix returns the focus to its own trigger, which does not exist when the screen owns `open`.
  const [opener] = useState(() => document.activeElement);

  const mods = installed.data?.items ?? [];
  const position = mods.findIndex((mod) => mod.workshopId === workshopId);
  const mod = position >= 0 ? mods[position] : undefined;
  const installedIds = new Set(mods.map((candidate) => candidate.workshopId));
  const warnings = (installed.data?.warnings ?? []).filter(
    (warning) => warning.workshopId === workshopId,
  );
  const details = item.data;
  const url = steamItemUrl(workshopId);

  const meta = details && (
    <>
      <p className="text-[12.5px] text-text-muted">
        {formatNumber(details.subscriptions, 0)} inscritos · atualizado{' '}
        {formatRelative(details.updatedAt)}
      </p>
      {details.tags.length > 0 && (
        <ul aria-label="Marcadores" className="flex flex-wrap gap-1">
          {details.tags.map((tag) => (
            <li
              key={tag}
              className="rounded-[5px] bg-surface-3 px-1.5 py-px text-[11px] text-text-soft"
            >
              {tag}
            </li>
          ))}
        </ul>
      )}
    </>
  );

  const header = (
    <>
      <ModImage
        decorative
        title={title}
        previewUrl={previewUrl}
        className="w-44 flex-none rounded-md"
      />
      <div className="flex min-w-0 flex-col gap-1.5">
        <DialogTitle className="break-words">{title}</DialogTitle>
        <DialogDescription className="mt-0 font-mono text-[12.5px]">
          Workshop ID {workshopId}
        </DialogDescription>
        {meta}
      </div>
    </>
  );

  const body = (
    <>
      {mod && (
        <ServerState mod={mod} position={position + 1} total={mods.length} warnings={warnings} />
      )}
      <Section title="Descrição">
        <DescriptionBlock
          item={item}
          onRetry={() => {
            void item.refetch();
          }}
        />
      </Section>
      {details && <RequiredItems item={details} installedIds={installedIds} />}
    </>
  );

  // Not before the list answers: the mod may already be there.
  const installButton = !readOnly && !installed.isPending && !mod && (
    <Button
      onClick={() => {
        onInstall(workshopId);
      }}
    >
      Instalar
    </Button>
  );
  const steamLink = url && (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Abrir ${title} na Steam, em outra aba`}
      className={buttonVariants({ variant: 'secondary' })}
    >
      Abrir na Steam
      <ExternalLinkIcon />
    </a>
  );
  const closeButton = (
    <Button variant="secondary" onClick={onClose}>
      Fechar
    </Button>
  );

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
        }}
        className="top-[60px] flex max-h-[calc(100dvh-100px)] w-[680px] flex-col overflow-hidden"
      >
        <DialogHeader className="flex gap-4 pb-0">{header}</DialogHeader>
        <div
          // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a scrollable region must be reachable by keyboard
          tabIndex={0}
          role="region"
          aria-label="Detalhes do mod"
          className="mt-4 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-[22px] pb-1"
        >
          {body}
        </div>
        <DialogFooter className="items-center">
          <div className="mr-auto">{steamLink}</div>
          {closeButton}
          {installButton}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
