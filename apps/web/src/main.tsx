import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { Providers } from './app/providers';
import './shared/ui/theme.css';

const container = document.getElementById('root');
if (!container) throw new Error('Missing #root element in index.html');

createRoot(container).render(
  <StrictMode>
    <Providers />
  </StrictMode>,
);
