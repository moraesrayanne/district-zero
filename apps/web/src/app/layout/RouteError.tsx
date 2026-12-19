import { PageTitle } from '@/shared/ui/PageTitle';
import { buttonVariants } from '@/shared/ui/primitives/button-variants';

import { ERROR_TITLE } from './page-titles';

// Loading a route's code fails after a new release, when the old file is gone: reloading fixes it.
export function RouteError() {
  return (
    <>
      <PageTitle>{ERROR_TITLE}</PageTitle>
      <p className="text-sm text-text-muted">
        Não foi possível abrir esta tela. Recarregar a página costuma resolver.
      </p>
      <button
        type="button"
        className={buttonVariants({ className: 'w-fit' })}
        onClick={() => window.location.reload()}
      >
        Recarregar a página
      </button>
    </>
  );
}
