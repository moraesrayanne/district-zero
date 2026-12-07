import { PageTitle } from '@/shared/ui/PageTitle';

import { ERROR_TITLE } from './page-titles';

// Loading a route's code fails after a new release, when the old file is gone: reloading fixes it.
export function RouteError() {
  return (
    <>
      <PageTitle>{ERROR_TITLE}</PageTitle>
      <p className="text-text-2">
        Não foi possível abrir esta tela. Recarregar a página costuma resolver.
      </p>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="rounded-md bg-accent-solid px-3 py-2 font-medium text-accent-solid-fg"
      >
        Recarregar a página
      </button>
    </>
  );
}
