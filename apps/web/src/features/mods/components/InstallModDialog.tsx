import { zodResolver } from '@hookform/resolvers/zod';
import {
  InstallModRequest,
  WorkshopNotFoundDetails,
  type InstallCheckResponse,
  type InstallModResponse,
  type WorkshopItemDetails,
} from '@dz/shared';
import { useState, type ReactNode } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';

import { isApiError } from '@/shared/api/errors';
import { ErrorMarkIcon, ExternalLinkIcon, OctagonIcon, OkMarkIcon } from '@/shared/ui/icons';
import { Button } from '@/shared/ui/primitives/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/primitives/dialog';
import { Skeleton } from '@/shared/ui/primitives/skeleton';
import { toast } from '@/shared/ui/primitives/sonner';
import { authorName } from '@/shared/utils/author';

import { useInstallCheck, useWorkshopItem } from '../hooks/useInstallDetails';
import { useInstallMod } from '../hooks/useInstallMod';
import { steamItemUrl } from '../utils/steam';

import { ModIdsField } from './ModIdsField';
import { ModPreview } from './ModPreview';

const NOT_FOUND_TEXT: Record<WorkshopNotFoundDetails['reason'], string> = {
  collection: 'Esse endereço é de uma coleção, não de um mod. Abra a coleção e escolha o mod.',
  other_app: 'Esse item é de outro jogo, não do Project Zomboid.',
  unavailable: 'Esse item não está disponível na Workshop (foi removido ou está privado).',
};

const RESULT_TEXT: Record<InstallModResponse['result'], (title: string) => string> = {
  applied: (title) => `${title} instalado. As mudanças valem na próxima vez que o servidor ligar.`,
  pending: (title) =>
    `Instalação pendente: ${title} será aplicado quando o servidor desligar ou reiniciar.`,
  discarded: (title) => `A remoção pendente de ${title} foi descartada: o mod continua instalado.`,
};

const OUTCOME_TEXT: Record<InstallCheckResponse['outcome'], string> = {
  apply_now: 'Grava agora. As mudanças valem na próxima vez que o servidor ligar.',
  pending: 'O servidor está ligado: a instalação fica pendente até ele desligar ou reiniciar.',
};

const MOD_IDS_SCHEMA = InstallModRequest.shape.modIds;

const FormValues = z.object({
  modIds: z.array(z.string()).superRefine((ids, context) => {
    if (ids.length === 0) {
      context.addIssue({ code: 'custom', message: 'Informe ao menos um Mod ID.' });
      return;
    }
    const invalid = ids.find((id) => !MOD_IDS_SCHEMA.element.safeParse(id).success);
    if (invalid !== undefined) {
      context.addIssue({
        code: 'custom',
        message: `O Mod ID "${invalid}" não pode ter ; nem =, espaço nas pontas, barra invertida no começo, ou passar de 100 caracteres.`,
      });
      return;
    }
    if (!MOD_IDS_SCHEMA.safeParse(ids).success) {
      context.addIssue({ code: 'custom', message: 'Use até 20 Mod IDs, sem repetir.' });
    }
  }),
  mapFolders: z.array(z.string()),
  acknowledgeMissingDependencies: z.boolean(),
});
type FormValues = z.infer<typeof FormValues>;

interface InstallModDialogProps {
  workshopId: string;
  // `installed` is true when the mod went in: the screen may go back to the one that asked for it.
  onClose: (installed: boolean) => void;
  // "Instalar este primeiro": the same window, for the item this one needs.
  onInstallFirst: (workshopId: string) => void;
}

function problemOf(error: unknown): string {
  if (!isApiError(error)) return 'Não foi possível ler o item agora. Tente de novo.';
  if (error.code !== 'WORKSHOP_ITEM_NOT_FOUND') return error.message;
  const details = WorkshopNotFoundDetails.safeParse(error.details);
  return details.success ? NOT_FOUND_TEXT[details.data.reason] : error.message;
}

function Shell({
  header,
  opener,
  onClose,
  children,
  footer,
}: {
  header: ReactNode;
  // What had the focus before the window opened: the focus goes back there when it closes.
  opener: Element | null;
  onClose: () => void;
  children?: ReactNode;
  footer: ReactNode;
}) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        className="top-[110px] w-[560px]"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
        }}
      >
        <DialogHeader className="flex gap-3.5 pb-0">{header}</DialogHeader>
        {children}
        <DialogFooter className="items-center">{footer}</DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RequiredItems({
  item,
  check,
  onInstallFirst,
}: {
  item: WorkshopItemDetails;
  check: InstallCheckResponse;
  onInstallFirst: (workshopId: string) => void;
}) {
  const missing = new Map(check.missingDependencies.map((entry) => [entry.workshopId, entry]));
  // The ones the check says are missing may not be among the item's own list (the list changed).
  const shown = [
    ...item.requiredItems,
    ...check.missingDependencies.filter(
      (entry) => !item.requiredItems.some((own) => own.workshopId === entry.workshopId),
    ),
  ];
  if (shown.length === 0) return null;

  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-[13px] font-medium">Itens que ele exige</p>
      <ul className="divide-y divide-border rounded-md border border-border">
        {shown.map((entry) => {
          const lacking = missing.has(entry.workshopId);
          const name =
            missing.get(entry.workshopId)?.title ?? entry.title ?? `Item ${entry.workshopId}`;
          return (
            <li key={entry.workshopId} className="flex items-center gap-2.5 px-3 py-2 text-[13px]">
              {lacking ? <OctagonIcon size={13} /> : <OkMarkIcon size={13} />}
              <span className="min-w-0 flex-1">
                {name} <span className="font-mono text-xs text-text-muted">{entry.workshopId}</span>
              </span>
              <span className="text-xs font-medium text-text-soft">
                {lacking ? 'Falta' : 'Instalado'}
              </span>
              {lacking && (
                <Button
                  size="sm"
                  variant="secondary"
                  aria-label={`Instalar ${name} primeiro`}
                  className="rounded-sm px-2.5 py-1 text-xs"
                  onClick={() => {
                    onInstallFirst(entry.workshopId);
                  }}
                >
                  Instalar este primeiro
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function InstallForm({
  item,
  check,
  opener,
  refreshCheck,
  onClose,
  onInstallFirst,
}: {
  item: WorkshopItemDetails;
  opener: Element | null;
  check: InstallCheckResponse;
  refreshCheck: () => void;
  onClose: (installed: boolean) => void;
  onInstallFirst: (workshopId: string) => void;
}) {
  const install = useInstallMod();
  const [problem, setProblem] = useState<string | null>(null);
  const form = useForm<FormValues>({
    resolver: zodResolver(FormValues),
    mode: 'onChange',
    defaultValues: {
      modIds: item.modIds,
      mapFolders: item.mapFolders,
      acknowledgeMissingDependencies: false,
    },
  });
  const { errors, isValid } = form.formState;
  const lacking = check.missingDependencies.length > 0;
  const url = steamItemUrl(item.workshopId);

  const submit = form.handleSubmit(async (values) => {
    setProblem(null);
    try {
      const result = await install.mutateAsync({
        workshopId: item.workshopId,
        modIds: values.modIds,
        mapFolders: values.mapFolders,
        acknowledgeMissingDependencies: lacking && values.acknowledgeMissingDependencies,
      });
      toast.success(RESULT_TEXT[result.result](item.title));
      onClose(true);
    } catch (error) {
      if (isApiError(error) && error.code === 'MISSING_DEPENDENCIES') {
        // The list of what is missing changed under the window: it asks again, with the new one.
        form.setValue('acknowledgeMissingDependencies', false);
        refreshCheck();
        setProblem('A lista do que falta mudou. Confira e confirme de novo.');
        return;
      }
      if (isApiError(error) && error.code === 'MOD_ALREADY_INSTALLED') refreshCheck();
      setProblem(
        isApiError(error) ? error.message : 'Não foi possível instalar o mod. Tente de novo.',
      );
    }
  });

  const blocked = check.alreadyInstalled;
  const acknowledged = useWatch({ control: form.control, name: 'acknowledgeMissingDependencies' });
  const needsAck = lacking && !acknowledged;
  const reason = blocked
    ? 'Este mod já está instalado ou tem uma instalação esperando.'
    : !isValid
      ? 'Corrija os Mod IDs.'
      : needsAck
        ? 'Instale o que falta ou marque "Instalar mesmo assim".'
        : undefined;
  const others = check.otherUsersPending.map(authorName);

  return (
    <Shell
      opener={opener}
      onClose={() => {
        if (!install.isPending) onClose(false);
      }}
      header={
        <>
          <ModPreview
            key={item.previewUrl ?? 'none'}
            title={item.title}
            previewUrl={item.previewUrl}
            size="dialog"
          />
          <div className="min-w-0">
            <DialogTitle>Instalar {item.title}</DialogTitle>
            <DialogDescription className="mt-[3px] font-mono text-[12.5px]">
              {url ? (
                <a
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Workshop ID ${item.workshopId}: abrir a página do item, em outra aba`}
                  className="inline-flex items-center gap-1 rounded-xs hover:text-text hover:underline"
                >
                  Workshop ID {item.workshopId}
                  <ExternalLinkIcon />
                </a>
              ) : (
                `Workshop ID ${item.workshopId}`
              )}
            </DialogDescription>
          </div>
        </>
      }
      footer={
        <>
          <span className="mr-auto max-w-[260px] text-[12.5px] leading-snug text-text-muted">
            {OUTCOME_TEXT[check.outcome]}
          </span>
          <Button
            variant="secondary"
            aria-disabled={install.isPending || undefined}
            onClick={() => {
              if (!install.isPending) onClose(false);
            }}
          >
            Cancelar
          </Button>
          <Button
            loading={install.isPending}
            aria-disabled={reason !== undefined || undefined}
            disabledReason={reason}
            onClick={() => void submit()}
          >
            Instalar
          </Button>
        </>
      }
    >
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (reason === undefined) void submit();
        }}
        className="flex flex-col gap-3.5 px-[22px] pt-4"
      >
        {blocked && (
          <p
            role="alert"
            className="flex items-start gap-1.5 text-[12.5px] font-medium text-state-fault-fg"
          >
            <ErrorMarkIcon size={13} className="mt-0.5 flex-none" />
            Este mod já está instalado ou tem uma instalação esperando.
          </p>
        )}
        <Controller
          control={form.control}
          name="modIds"
          render={({ field }) => (
            <ModIdsField
              values={field.value}
              onChange={field.onChange}
              detected={item.modIds.length}
              error={errors.modIds?.message}
            />
          )}
        />
        {item.mapFolders.length > 0 && (
          <fieldset className="flex flex-col gap-1.5">
            <legend className="text-[13px] font-medium">Mapas do mod</legend>
            <Controller
              control={form.control}
              name="mapFolders"
              render={({ field }) => (
                <>
                  {item.mapFolders.map((folder) => (
                    <label key={folder} className="flex items-center gap-2 text-[13px]">
                      <input
                        type="checkbox"
                        checked={field.value.includes(folder)}
                        onChange={(event) => {
                          field.onChange(
                            event.target.checked
                              ? [...field.value, folder]
                              : field.value.filter((candidate) => candidate !== folder),
                          );
                        }}
                        className="accent-primary"
                      />
                      <span className="font-mono">{folder}</span>
                    </label>
                  ))}
                </>
              )}
            />
            <p className="text-[12.5px] text-text-muted">
              O mapa entra na lista antes de <span className="font-mono">Muldraugh, KY</span>.
            </p>
          </fieldset>
        )}
        <RequiredItems item={item} check={check} onInstallFirst={onInstallFirst} />
        {lacking && (
          <label className="flex items-center gap-2 text-[13px] font-medium">
            <input
              type="checkbox"
              {...form.register('acknowledgeMissingDependencies')}
              className="accent-primary"
            />
            Instalar mesmo assim
          </label>
        )}
        {others.length > 0 && (
          <p className="rounded-md border border-mark-changed-border bg-mark-changed-bg px-3 py-2 text-[12.5px] leading-normal text-pending-text">
            {others.join(', ')} já {others.length === 1 ? 'tem' : 'têm'} mudanças pendentes. A sua
            entra junto e tudo é aplicado de uma vez.
          </p>
        )}
        {problem && (
          <p
            role="alert"
            className="flex items-start gap-1.5 text-[12.5px] font-medium text-state-fault-fg"
          >
            <ErrorMarkIcon size={13} className="mt-0.5 flex-none" />
            {problem}
          </p>
        )}
      </form>
    </Shell>
  );
}

// "Instalar" on a card, or the ID typed above the list. It reads the item and the check together,
// and only then shows the form: the Mod IDs found on the page (editable), the maps, what the mod
// needs and whether the change goes in now or waits.
export function InstallModDialog({ workshopId, onClose, onInstallFirst }: InstallModDialogProps) {
  const item = useWorkshopItem(workshopId);
  const check = useInstallCheck(workshopId);
  // The window changes its content while it loads, so what had the focus is kept here.
  const [opener] = useState(() => document.activeElement);

  if (item.data && check.data) {
    return (
      <InstallForm
        key={workshopId}
        item={item.data}
        check={check.data}
        opener={opener}
        refreshCheck={() => {
          void check.refetch();
        }}
        onClose={onClose}
        onInstallFirst={onInstallFirst}
      />
    );
  }

  const failure = item.isError ? item.error : check.isError ? check.error : null;
  const close = () => {
    onClose(false);
  };

  if (failure) {
    return (
      <Shell
        opener={opener}
        onClose={close}
        header={
          <div>
            <DialogTitle>Instalar mod</DialogTitle>
            <DialogDescription className="mt-[3px] text-[13px]">
              {problemOf(failure)}
            </DialogDescription>
          </div>
        }
        footer={
          <>
            <Button variant="secondary" onClick={close}>
              Fechar
            </Button>
            <Button
              onClick={() => {
                void item.refetch();
                void check.refetch();
              }}
            >
              Tentar de novo
            </Button>
          </>
        }
      />
    );
  }

  return (
    <Shell
      opener={opener}
      onClose={close}
      header={
        <div>
          <DialogTitle>Instalar mod</DialogTitle>
          <DialogDescription className="mt-[3px] text-[13px]">
            Lendo o item na Workshop e conferindo o que falta.
          </DialogDescription>
        </div>
      }
      footer={
        <Button variant="secondary" onClick={close}>
          Cancelar
        </Button>
      }
    >
      <div role="status" className="flex flex-col gap-2 px-[22px] pt-4">
        <span className="sr-only">Carregando o item</span>
        <Skeleton className="h-9" />
        <Skeleton className="h-16 rounded-md" />
      </div>
    </Shell>
  );
}
