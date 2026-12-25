import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { CatalogueProvider } from './hooks/useCatalogue';
import { PreferencesProvider } from './hooks/usePreferences';
import { UIProvider } from './hooks/useUI';
import { watchKeyboard } from './utils/device';
import './index.css';

watchKeyboard();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PreferencesProvider>
      <UIProvider>
        <CatalogueProvider>
          <App />
        </CatalogueProvider>
      </UIProvider>
    </PreferencesProvider>
  </StrictMode>,
);
