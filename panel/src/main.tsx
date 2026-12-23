import '@fontsource-variable/figtree';
import '@fontsource-variable/gabarito';
import './app.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Toasty } from '@cloudflare/kumo';
import { App } from './App';
import { applyTheme } from './theme';

applyTheme();
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Toasty>
      <App />
    </Toasty>
  </StrictMode>
);
