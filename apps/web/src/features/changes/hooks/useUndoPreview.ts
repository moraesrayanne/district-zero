import { useQuery } from '@tanstack/react-query';

import { getUndoPreview } from '../api';
import { changesKeys } from '../keys';

export function useUndoPreview() {
  return useQuery({
    queryKey: changesKeys.undo(),
    queryFn: ({ signal }) => getUndoPreview(signal),
  });
}
