import type { InstalledMod, RemoveModResponse } from '@dz/shared';
import { useCallback, useState } from 'react';

import { PageHeader } from '@/app/layout/PageHeader';
import { useIsOperator } from '@/features/auth';
import { Banner } from '@/shared/ui/Banner';
import { toast } from '@/shared/ui/primitives/sonner';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/ui/primitives/tabs';

import { useInstalledMods } from '../hooks/useInstalledMods';
import { useWorkshopSearchParams } from '../hooks/useWorkshopSearchParams';

import { InstalledTab } from './InstalledTab';
import { ModDetailsDialog } from './ModDetailsDialog';
import { InstallModDialog } from './InstallModDialog';
import { NewlyFailedBanner } from './NewlyFailedBanner';
import { RemoveModDialog } from './RemoveModDialog';
import { WorkshopTab } from './WorkshopTab';

const REMOVED_TEXT: Record<RemoveModResponse['result'], { title: string; description?: string }> = {
  applied: {
    title: 'Mod removido.',
    description: 'As mudanças valem na próxima vez que o servidor ligar.',
  },
  pending: {
    title: 'Remoção pendente:',
    description: 'será aplicada quando o servidor desligar ou reiniciar.',
  },
  discarded: { title: 'A mudança pendente deste mod foi descartada.' },
};

// The Mods screen: the Workshop to find and install, and the installed list to check and remove.
export function ModsPage() {
  const { tab, setTab } = useWorkshopSearchParams();
  const installed = useInstalledMods();
  const readOnly = useIsOperator();
  // The window of installation, as a stack: "Instalar este primeiro" opens the item that is
  // needed on top, and closing it with the mod installed goes back to the one underneath.
  const [installing, setInstalling] = useState<string[]>([]);
  const installingNow = installing.at(-1);
  // The mod whose details are open: the details stay under the window of installation.
  const [viewing, setViewing] = useState<{
    workshopId: string;
    title: string;
    previewUrl: string | null;
  } | null>(null);
  const [removing, setRemoving] = useState<InstalledMod | null>(null);
  const view = useCallback(
    (mod: { workshopId: string; title: string; previewUrl: string | null }) => {
      setViewing({ workshopId: mod.workshopId, title: mod.title, previewUrl: mod.previewUrl });
    },
    [],
  );

  return (
    <>
      <PageHeader
        eyebrow="Steam Workshop"
        title="Mods"
        alerts={
          <>
            {readOnly && (
              <Banner
                tone="neutral"
                title="Seu perfil só pode ver os mods"
                description="Instalar e remover mods é com o Administrador. Você pode ver a lista, os detalhes e a Workshop."
              />
            )}
            <NewlyFailedBanner />
          </>
        }
      />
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
            {installed.data && (
              <span className="font-mono text-xs font-normal text-text-muted">
                {installed.data.items.length}
              </span>
            )}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="workshop">
          <WorkshopTab
            onInstall={(workshopId) => {
              setInstalling([workshopId]);
            }}
            onOpen={view}
            onShowInstalled={() => {
              setTab('installed');
            }}
          />
        </TabsContent>
        <TabsContent value="installed">
          <InstalledTab
            onRemove={setRemoving}
            onOpen={view}
            onBrowseWorkshop={() => {
              setTab('workshop');
            }}
          />
        </TabsContent>
      </Tabs>

      {viewing && (
        <ModDetailsDialog
          key={viewing.workshopId}
          {...viewing}
          onClose={() => {
            setViewing(null);
          }}
          onInstall={(workshopId) => {
            setInstalling([workshopId]);
          }}
        />
      )}

      {installingNow && !readOnly && (
        <InstallModDialog
          key={installingNow}
          workshopId={installingNow}
          onClose={(installedNow) => {
            // Back to the mod that asked for this one only if this one went in.
            setInstalling((stack) => (installedNow ? stack.slice(0, -1) : []));
          }}
          onInstallFirst={(workshopId) => {
            setInstalling((stack) => [...stack, workshopId]);
          }}
        />
      )}

      {removing && !readOnly && (
        <RemoveModDialog
          key={removing.workshopId}
          mod={removing}
          onClose={() => {
            setRemoving(null);
          }}
          onRemoved={(response) => {
            const { title, description } = REMOVED_TEXT[response.result];
            toast.success(title, { description });
          }}
        />
      )}
    </>
  );
}
