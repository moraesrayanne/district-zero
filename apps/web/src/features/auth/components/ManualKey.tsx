import { useState } from 'react';

import { useCopyToClipboard } from '@/shared/hooks/useCopyToClipboard';
import { Button } from '@/shared/ui/primitives/button';

import { groupKey } from '../group-key';
import { FIRST_ACCESS_TEXT } from '../messages';

// The key for whoever cannot read the QR code. The copied text goes without the spaces.
export function ManualKey({ secret }: { secret: string }) {
  const { copied, copy } = useCopyToClipboard();
  const [failed, setFailed] = useState(false);

  async function copyKey() {
    setFailed(!(await copy(secret)));
  }

  return (
    <div
      role="group"
      aria-label="Chave manual"
      className="flex items-center gap-2 rounded-[8px] border border-border bg-surface-2 px-2.5 py-[9px]"
    >
      <span className="flex-1 font-mono text-[13px] font-medium tracking-[0.06em] break-all">
        {groupKey(secret)}
      </span>
      <Button
        variant="secondary"
        aria-label="Copiar chave"
        onClick={() => void copyKey()}
        className="rounded-[6px] px-[9px] py-[5px] text-[12.5px]"
      >
        {copied ? 'Copiado' : 'Copiar'}
      </Button>
      <span role="status" className="sr-only">
        {copied && 'Chave copiada'}
        {failed && FIRST_ACCESS_TEXT.copyFailed}
      </span>
    </div>
  );
}
