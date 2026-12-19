import { ExternalLinkIcon } from '@/shared/ui/icons';
import { ModTile } from '@/shared/ui/ModTile';

import type { WorldGroup } from '../types';

// The line that opens the options of one mod inside the "Mods" category.
export function ModGroupHeader({ group }: { group: WorldGroup }) {
  return (
    <div className="mt-[18px] mb-0.5 flex items-center gap-2.5 py-1.5">
      {group.abbr && <ModTile abbr={group.abbr} size="group" />}
      <h3 className="text-[13.5px] font-semibold">{group.name}</h3>
      {group.workshopId && (
        <a
          href={`https://steamcommunity.com/sharedfiles/filedetails/?id=${group.workshopId}`}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Ver ${group.name} na Workshop (abre em outra aba)`}
          className="ml-auto flex items-center gap-1.5 text-[12.5px] text-text-muted hover:text-text"
        >
          Ver na Workshop
          <ExternalLinkIcon className="size-3" />
        </a>
      )}
    </div>
  );
}
