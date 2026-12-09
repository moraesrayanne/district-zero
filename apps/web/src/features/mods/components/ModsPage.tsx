import type { InstalledMod, RemoveModResponse } from '@dz/shared';
import { useCallback, useState } from 'react';

import { PageHeader } from '@/app/layout/PageHeader';
import { toast } from '@/shared/ui/primitives/sonner';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/ui/primitives/tabs';

import { useInstalledMods } from '../hooks/useInstalledMods';

import { InstalledTab } from './InstalledTab';
import { NewlyFailedBanner } from './NewlyFailedBanner';
import { RemovalLockedBanner } from './RemovalLockedBanner';
import { RemoveModDialog } from './RemoveModDialog';
import { WorkshopTab } from './WorkshopTab';

export type ModsTab = 'workshop' | 'installed';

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

export interface ModsPageProps {
  // The tab lives in the address (?tab=installed), so a link or a reload comes back to it.
  tab: ModsTab;
  onTabChange: (tab: ModsTab) => void;
}

// The Mods screen: the Workshop to find and install, and the installed list to check and remove.
export function ModsPage({ tab, onTabChange }: ModsPageProps) {
  const installed = useInstalledMods();
  const [removing, setRemoving] = useState<InstalledMod | null>(null);
  const [lockedUntil, setLockedUntil] = useState<string | null>(null);
  const unlock = useCallback(() => {
    setLockedUntil(null);
  }, []);

  return (
    <>
      <PageHeader
        eyebrow="Steam Workshop"
        title="Mods"
        alerts={
          <>
            <NewlyFailedBanner />
            {lockedUntil && <RemovalLockedBanner lockedUntil={lockedUntil} onElapsed={unlock} />}
          </>
        }
      />
      <Tabs
        value={tab}
        onValueChange={(value) => {
          onTabChange(value === 'installed' ? 'installed' : 'workshop');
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
            onShowInstalled={() => {
              onTabChange('installed');
            }}
          />
        </TabsContent>
        <TabsContent value="installed">
          <InstalledTab
            onRemove={setRemoving}
            onBrowseWorkshop={() => {
              onTabChange('workshop');
            }}
          />
        </TabsContent>
      </Tabs>

      {removing && (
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
          onLocked={setLockedUntil}
        />
      )}
    </>
  );
}
