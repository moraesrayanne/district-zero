import { useState } from 'react';

import { NavIcon } from '@/shared/ui/icons';
import { Button } from '@/shared/ui/primitives/button';

import { useTranslatedDescription } from '../hooks/useTranslatedDescription';
import { languageName } from '../utils/translate';

import { DescriptionSkeleton } from './DescriptionSkeleton';
import { DescriptionText } from './DescriptionText';

// The description in Portuguese when the page is written in another language, with the language it
// came from and a way back to the original text.
export function TranslatedDescription({ raw }: { raw: string }) {
  const { lines, status, translated, sourceLanguage } = useTranslatedDescription(raw);
  const [showOriginal, setShowOriginal] = useState(false);

  if (status === 'loading') return <DescriptionSkeleton label="Traduzindo a descrição" />;
  if (status !== 'translated' || !translated || !sourceLanguage) {
    return <DescriptionText lines={lines} />;
  }

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center gap-2 text-xs text-text-muted">
        <NavIcon name="mundo" />
        <span role="status">
          {showOriginal
            ? `Texto original, em ${languageName(sourceLanguage)}`
            : `Traduzido do ${languageName(sourceLanguage)}`}
        </span>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => {
            setShowOriginal((current) => !current);
          }}
        >
          {showOriginal ? 'Ver tradução' : 'Ver original'}
        </Button>
      </div>
      <DescriptionText lines={showOriginal ? lines : translated} />
    </div>
  );
}
