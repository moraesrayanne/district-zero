import { useState } from 'react';

import { ModTile } from '@/shared/ui/ModTile';

import { abbreviation } from '../utils/steam';

interface ModPreviewProps {
  title: string;
  previewUrl: string | null;
}

// The preview of the item. Without one, or when it fails to load, the striped tile takes its
// place at the same size, so the row does not jump.
export function ModPreview({ title, previewUrl }: ModPreviewProps) {
  const [failed, setFailed] = useState(false);
  if (!previewUrl || failed) return <ModTile abbr={abbreviation(title)} size="row" />;

  return (
    <img
      src={previewUrl}
      alt={title}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => {
        setFailed(true);
      }}
      className="size-10 flex-none rounded-[7px] bg-surface-3 object-cover"
    />
  );
}
