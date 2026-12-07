import { Link } from '@tanstack/react-router';

import { PageTitle } from '@/shared/ui/PageTitle';

import { NOT_FOUND_TITLE } from './page-titles';

export function NotFoundPage() {
  return (
    <>
      <PageTitle>{NOT_FOUND_TITLE}</PageTitle>
      <p className="text-text-2">Este endereço não existe no dashboard.</p>
      <Link
        to="/"
        className="inline-block rounded-md bg-accent-solid px-3 py-2 font-medium text-accent-solid-fg"
      >
        Voltar ao Painel
      </Link>
    </>
  );
}
