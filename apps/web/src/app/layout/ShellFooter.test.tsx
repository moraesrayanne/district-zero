import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { ShellFooter } from './ShellFooter';
import { ShellFooterContext } from './shell-footer-context';

describe('ShellFooter', () => {
  it('puts its children in the footer the shell provides', () => {
    const footer = document.createElement('div');
    footer.dataset.testid = 'footer';
    document.body.append(footer);

    render(
      <ShellFooterContext.Provider value={footer}>
        <ShellFooter>
          <button>Ligar</button>
        </ShellFooter>
      </ShellFooterContext.Provider>,
    );

    expect(footer).toContainElement(screen.getByRole('button', { name: 'Ligar' }));
    footer.remove();
  });

  it('renders nothing when there is no footer, as on a computer', () => {
    render(
      <ShellFooter>
        <button>Ligar</button>
      </ShellFooter>,
    );

    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
