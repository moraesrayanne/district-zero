import { Link } from '@tanstack/react-router';

import { PageTitle } from '@/shared/ui/PageTitle';
import { buttonVariants } from '@/shared/ui/primitives/button-variants';

import { NOT_FOUND_TITLE } from './page-titles';

export function NotFoundPage() {
  return (
    <>
      <PageTitle>{NOT_FOUND_TITLE}</PageTitle>
      <p className="text-sm text-text-muted">Este endereço não existe no dashboard.</p>
      <Link to="/" className={buttonVariants({ className: 'w-fit' })}>
        Voltar ao Painel
      </Link>
    </>
  );
}
