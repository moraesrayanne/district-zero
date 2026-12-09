import {
  ModProvidesMapDetails,
  NoRecentBackupDetails,
  type InstalledMod,
  type RemovalCheckResponse,
  type RemoveModResponse,
} from '@dz/shared';
import { Link } from '@tanstack/react-router';
import { useRef, useState, type ReactNode, type RefObject } from 'react';

import { isScreenOpen } from '@/app/features';
import { PasswordConfirmDialog } from '@/features/auth';
import { isApiError } from '@/shared/api/errors';
import { LockIcon, TriangleMarkIcon } from '@/shared/ui/icons';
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
import { formatDateTime } from '@/shared/utils/datetime';

import { useRemovalCheck } from '../hooks/useRemovalCheck';
import { useRemoveMod } from '../hooks/useRemoveMod';

// Why the removal cannot go on. It comes from the check, or from the answer to the removal itself
// when the world changed while the dialog was open.
type Stop =
  | { kind: 'map_in_use'; maps: string[] }
  | { kind: 'map_unknown' }
  | { kind: 'no_backup'; lastBackupAt: string | null };

const DATA_LOSS_QUESTION =
  'Remover um mod de um mundo em andamento pode apagar coisas que já existem nele.';

const OUTCOME_TEXT: Record<RemovalCheckResponse['outcome'], string> = {
  apply_now:
    'O servidor está desligado: o mod sai da lista agora e a mudança vale na próxima vez que ele ligar.',
  pending:
    'O servidor está ligado: a remoção fica pendente e é aplicada quando ele desligar ou reiniciar.',
};

interface RemoveModDialogProps {
  mod: InstalledMod;
  // Every way out of the dialog: cancel, Esc, the end of the removal.
  onClose: () => void;
  onRemoved: (response: RemoveModResponse) => void;
  // Too many wrong passwords: the screen tells until when (ISO time).
  onLocked: (lockedUntil: string) => void;
}

function stopFromCheck(check: RemovalCheckResponse): Stop | null {
  if (check.blocked?.reason === 'map_in_use')
    return { kind: 'map_in_use', maps: check.blocked.maps };
  if (check.blocked) return { kind: 'map_unknown' };
  if (!check.backup.recent) return { kind: 'no_backup', lastBackupAt: check.backup.lastSuccessAt };
  return null;
}

// The API refuses with the same reasons when the check was out of date by the time of the removal.
function stopFromError(error: unknown): Stop | null {
  if (!isApiError(error)) return null;
  if (error.code === 'MOD_PROVIDES_MAP_IN_USE') {
    const details = ModProvidesMapDetails.safeParse(error.details);
    if (!details.success) return null;
    if (details.data.reason === 'map_unknown') return { kind: 'map_unknown' };
    return { kind: 'map_in_use', maps: details.data.maps };
  }
  if (error.code === 'NO_RECENT_BACKUP') {
    const details = NoRecentBackupDetails.safeParse(error.details);
    return { kind: 'no_backup', lastBackupAt: details.success ? details.data.lastBackupAt : null };
  }
  return null;
}

function Shell({
  title,
  description,
  onClose,
  children,
  footer,
  icon,
  focusRef,
}: {
  title: string;
  description: ReactNode;
  onClose: () => void;
  children?: ReactNode;
  footer: ReactNode;
  icon?: ReactNode;
  // What takes the focus when the dialog opens, instead of the first control.
  focusRef?: RefObject<HTMLElement | null>;
}) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        className="top-[110px] w-[520px]"
        onOpenAutoFocus={(event) => {
          if (!focusRef) return;
          event.preventDefault();
          focusRef.current?.focus();
        }}
      >
        <DialogHeader className="flex flex-col gap-2">
          {icon && (
            <span
              aria-hidden
              className="grid size-10 place-items-center rounded-md border border-border-strong bg-surface-3 [&_svg]:size-[18px]"
            >
              {icon}
            </span>
          )}
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className={icon ? 'mt-0' : undefined}>{description}</DialogDescription>
        </DialogHeader>
        {children}
        <DialogFooter>{footer}</DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Instruction({ children }: { children: ReactNode }) {
  return (
    <p className="mx-[22px] mt-3.5 rounded-md border border-border bg-surface-1 px-3.5 py-3 text-[13px] leading-[1.6] text-text-soft">
      {children}
    </p>
  );
}

function StopDialog({
  mod,
  stop,
  onClose,
}: {
  mod: InstalledMod;
  stop: Stop;
  onClose: () => void;
}) {
  const confirmRef = useRef<HTMLButtonElement>(null);
  const worldOpen = isScreenOpen('world');
  const maps = stop.kind === 'map_in_use' ? stop.maps : [];

  const description =
    stop.kind === 'map_in_use' ? (
      <>
        Ele traz {maps.length > 1 ? 'os mapas' : 'o mapa'}{' '}
        <span className="font-mono text-text">{maps.join(', ')}</span>, que está em uso pelo mundo
        atual. Sem ele, partes do mundo salvo deixariam de existir.
      </>
    ) : stop.kind === 'map_unknown' ? (
      'Não deu para saber se algum mapa dele está em uso pelo mundo atual. Por segurança, ele fica onde está.'
    ) : (
      'Para remover um mod, o painel exige um backup recente do mundo, e não achou um.'
    );

  const how =
    stop.kind === 'map_in_use' ? (
      <>
        <b className="font-semibold text-text">Para remover:</b> primeiro tire{' '}
        <span className="font-mono">{maps.join(', ')}</span> da lista de mapas em Mundo › Mundo e
        mapa. Isso também exige recomeçar o mundo.
      </>
    ) : stop.kind === 'map_unknown' ? (
      <>
        <b className="font-semibold text-text">O que fazer:</b> abra Mundo › Mundo e mapa, confira a
        lista de mapas e tente de novo. Se o aviso continuar, a remoção só dá por SSH.
      </>
    ) : (
      <>
        <b className="font-semibold text-text">Último backup conferido:</b>{' '}
        {stop.lastBackupAt ? formatDateTime(stop.lastBackupAt) : 'nenhum até agora'}.{' '}
        <b className="font-semibold text-text">Para remover:</b> faça um backup em Backups e tente
        de novo.
      </>
    );

  return (
    <Shell
      title={`${mod.title} não pode ser removido`}
      description={description}
      onClose={onClose}
      icon={<LockIcon />}
      focusRef={confirmRef}
      footer={
        <>
          {worldOpen && stop.kind !== 'no_backup' && (
            <Link to="/world" hash="world-map" className={buttonVariants({ variant: 'secondary' })}>
              Ir para Mundo e mapa
            </Link>
          )}
          <Button ref={confirmRef} onClick={onClose}>
            Entendi
          </Button>
        </>
      }
    >
      <Instruction>{how}</Instruction>
    </Shell>
  );
}

function Warning({
  check,
  acknowledged,
  onAcknowledge,
}: {
  check: RemovalCheckResponse;
  acknowledged: boolean;
  onAcknowledge: (value: boolean) => void;
}) {
  const { dependents, backup, outcome } = check;

  return (
    <div className="mb-3 flex flex-col gap-3">
      <ul className="list-disc rounded-md border border-danger-border bg-danger-bg py-3 pr-3.5 pl-8 text-[13px] leading-[1.6] text-danger-list-text">
        <li>Itens, veículos e construções deste mod podem sumir do mundo salvo.</li>
        <li>Personagens que carregam itens dele podem perdê-los.</li>
      </ul>

      {dependents.length > 0 && (
        <div>
          <p className="mb-1.5 text-[13px] font-medium">
            {dependents.length === 1
              ? '1 mod depende dele'
              : `${dependents.length} mods dependem dele`}
          </p>
          <ul aria-label="Mods que dependem dele" className="rounded-md border border-border">
            {dependents.map((dependent) => (
              <li
                key={dependent.workshopId}
                className="-mb-px flex items-center gap-2.5 border-b border-border px-3 py-[9px] text-[13px]"
              >
                <TriangleMarkIcon />
                {dependent.title}
                <span className="ml-auto text-xs text-text-muted">vai parar de carregar</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <p className="text-[13px] leading-[1.6] text-text-soft">
        Último backup conferido:{' '}
        <b className="font-semibold text-text">
          {backup.lastSuccessAt ? formatDateTime(backup.lastSuccessAt) : 'sem data'}
        </b>
        . {OUTCOME_TEXT[outcome]}
      </p>

      <label className="flex items-center gap-2 text-[13px] font-medium">
        <input
          type="checkbox"
          checked={acknowledged}
          onChange={(event) => {
            onAcknowledge(event.target.checked);
          }}
          className="accent-primary"
        />
        Li o aviso
      </label>
    </div>
  );
}

// Removing a mod is the most dangerous thing the screen does, so it goes in steps: the dialog
// first checks the map, the backup and the dependents; only a removal that can go on asks for
// the warning to be read and for the password.
export function RemoveModDialog({ mod, onClose, onRemoved, onLocked }: RemoveModDialogProps) {
  const check = useRemovalCheck(mod.workshopId);
  const remove = useRemoveMod();
  const [acknowledged, setAcknowledged] = useState(false);
  // What the removal itself answered, when it contradicts the check.
  const [refused, setRefused] = useState<Stop | null>(null);

  if (check.isPending) {
    return (
      <Shell
        title={`Remover ${mod.title}?`}
        description="Conferindo o mapa, o backup e quem depende dele."
        onClose={onClose}
        footer={
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
        }
      >
        <div role="status" className="mx-[22px] mt-3.5 flex flex-col gap-2">
          <span className="sr-only">Conferindo se o mod pode ser removido</span>
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-16 rounded-md" />
        </div>
      </Shell>
    );
  }

  if (check.isError) {
    return (
      <Shell
        title={`Remover ${mod.title}?`}
        description={
          isApiError(check.error) ? check.error.message : 'Não foi possível conferir o mod agora.'
        }
        onClose={onClose}
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              Fechar
            </Button>
            <Button
              onClick={() => {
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

  const stop = refused ?? stopFromCheck(check.data);
  if (stop) return <StopDialog mod={mod} stop={stop} onClose={onClose} />;

  return (
    <PasswordConfirmDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={`Remover ${check.data.title}?`}
      description={DATA_LOSS_QUESTION}
      confirmLabel="Remover mod"
      tone="danger"
      confirmDisabled={!acknowledged}
      onConfirm={async (password) => {
        try {
          onRemoved(await remove.mutateAsync({ workshopId: mod.workshopId, password }));
        } catch (error) {
          // The world changed since the check: the dialog turns into the explanation.
          const reason = stopFromError(error);
          if (reason) setRefused(reason);
          throw error;
        }
      }}
      onLocked={(lockedUntil) => {
        onLocked(lockedUntil);
        onClose();
      }}
    >
      <Warning check={check.data} acknowledged={acknowledged} onAcknowledge={setAcknowledged} />
    </PasswordConfirmDialog>
  );
}
