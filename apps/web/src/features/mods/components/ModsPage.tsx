import { lazy, Suspense, useState } from 'react';

import { PageHeader } from '@/app/layout/PageHeader';
import { EmptyState } from '@/shared/ui/EmptyState';
import { PlusIcon } from '@/shared/ui/icons';
import { Button } from '@/shared/ui/primitives/button';
import { toast } from '@/shared/ui/primitives/sonner';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/ui/primitives/tabs';

import { useModsActions, useModsOverview } from '../hooks/useMods';
import type { InstalledMod, WorkshopMod, WorkshopQuery } from '../types';

import { InstalledTab } from './InstalledTab';
import { InstallModDialog } from './InstallModDialog';
import { PendingBanner } from './PendingBanner';
import { RemoveBlockedDialog } from './RemoveBlockedDialog';
import { RemoveModDialog } from './RemoveModDialog';
import { WorkshopTab } from './WorkshopTab';

// The picker of sample states is for development: the condition stays inline, so the build drops
// the import (and the scenarios) in production.
const ScenarioPicker = import.meta.env.DEV ? lazy(() => import('../dev/ScenarioPicker')) : null;

const AFTER_START = 'Vale na próxima vez que o jogo ligar.';

type TabName = 'workshop' | 'installed';

type Dialog =
  | { kind: 'install'; mod: WorkshopMod }
  | { kind: 'remove'; mod: InstalledMod }
  | { kind: 'blocked'; mod: InstalledMod };

const FIRST_PAGE: WorkshopQuery = { text: '', sort: 'hot', page: 1, perPage: 12 };

// The Mods screen (DZ Mods): the Workshop to find and install, and the installed list to remove.
// Whether the data is the sample or the real server is not its business.
export function ModsPage() {
  const overview = useModsOverview();
  const actions = useModsActions();
  const [tab, setTab] = useState<TabName>('workshop');
  const [query, setQuery] = useState(FIRST_PAGE);
  const [dialog, setDialog] = useState<Dialog | null>(null);

  const installed = overview.data?.installed ?? [];
  const installedNames = new Set(installed.map((mod) => mod.name));
  const closeDialog = (open: boolean) => {
    if (!open) setDialog(null);
  };

  const installById = () => {
    actions.lookup.mutate('', {
      onSuccess: (mod) => {
        setDialog({ kind: 'install', mod });
      },
    });
  };

  const askRemove = (mod: InstalledMod) => {
    setDialog({ kind: mod.mapInUse ? 'blocked' : 'remove', mod });
  };

  return (
    <>
      <PageHeader
        eyebrow="Steam Workshop"
        title="Mods"
        actions={
          <Button
            variant="secondary"
            iconStart={<PlusIcon />}
            className="px-[13px]"
            onClick={installById}
          >
            Instalar por ID
          </Button>
        }
      />
      <PendingBanner pending={overview.data?.pending ?? []} />
      {overview.isError ? (
        <EmptyState
          title="Não foi possível carregar os mods"
          description="Não deu para ler a lista de mods agora. Tente de novo em instantes."
          actions={
            <Button
              variant="secondary"
              onClick={() => {
                void overview.refetch();
              }}
            >
              Tentar de novo
            </Button>
          }
        />
      ) : (
        <Tabs
          value={tab}
          onValueChange={(value) => {
            setTab(value === 'installed' ? 'installed' : 'workshop');
          }}
          className="gap-(--dz-gap)"
        >
          <TabsList aria-label="Mods">
            <TabsTrigger value="workshop">Workshop</TabsTrigger>
            <TabsTrigger value="installed">
              Instalados
              {overview.data && (
                <span className="font-mono text-xs font-normal text-text-muted">
                  {installed.length}
                </span>
              )}
            </TabsTrigger>
          </TabsList>
          <TabsContent value="workshop">
            <WorkshopTab
              query={query}
              onQueryChange={(change) => {
                setQuery((current) => ({ ...current, ...change }));
              }}
              installedNames={installedNames}
              onInstall={(mod) => {
                setDialog({ kind: 'install', mod });
              }}
              onInstallById={installById}
              onShowInstalled={() => {
                setTab('installed');
              }}
            />
          </TabsContent>
          <TabsContent value="installed">
            <InstalledTab onRemove={askRemove} />
          </TabsContent>
        </Tabs>
      )}

      <InstallModDialog
        mod={dialog?.kind === 'install' ? dialog.mod : null}
        onOpenChange={closeDialog}
        onInstall={async (request) => {
          await actions.install.mutateAsync(request);
          const name = dialog?.kind === 'install' ? dialog.mod.name : '';
          toast.success(`${name} instalado`, { description: AFTER_START });
        }}
      />
      <RemoveModDialog
        mod={dialog?.kind === 'remove' ? dialog.mod : null}
        onOpenChange={closeDialog}
        onRemove={async (workshopId, password) => {
          await actions.remove.mutateAsync({ workshopId, password });
          const name = dialog?.kind === 'remove' ? dialog.mod.name : '';
          toast.success(`${name} removido`, { description: AFTER_START });
        }}
      />
      <RemoveBlockedDialog
        mod={dialog?.kind === 'blocked' ? dialog.mod : null}
        onOpenChange={closeDialog}
      />
      {ScenarioPicker && (
        <Suspense fallback={null}>
          <ScenarioPicker />
        </Suspense>
      )}
    </>
  );
}
