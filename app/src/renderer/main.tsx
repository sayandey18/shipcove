import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { StoreProvider } from './state/store';
import './styles.css';
import { applyTheme, cachedThemePreference, resolveTheme } from './theme';

// Before the first paint, so a dark-mode user never sees a white flash.
applyTheme(resolveTheme(cachedThemePreference()));

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <StoreProvider>
      <App />
    </StoreProvider>
  </StrictMode>,
);
