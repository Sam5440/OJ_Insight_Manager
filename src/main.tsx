import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import AdminPage from './Admin';
import SharePage from './components/SharePage';
import { initTheme } from './lib/theme';
import { I18nProvider } from './lib/i18n';
import { ConfirmProvider, ToastProvider, TooltipProvider } from './components/ui';
import './styles/globals.css';

initTheme();

function Root() {
  const [hash, setHash] = React.useState(window.location.hash);
  React.useEffect(() => {
    const onChange = () => setHash(window.location.hash);
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  const shareMatch = /^#\/share\/([\w-]+)$/.exec(hash);
  if (shareMatch) return <SharePage token={shareMatch[1]} />;
  if (hash.startsWith('#/admin')) return <AdminPage />;
  return <App />;
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <I18nProvider>
      <TooltipProvider>
        <ConfirmProvider>
          <ToastProvider>
            <Root />
          </ToastProvider>
        </ConfirmProvider>
      </TooltipProvider>
    </I18nProvider>
  </React.StrictMode>,
);

if (import.meta.env.PROD && !('__TAURI_INTERNALS__' in window) && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => { /* ignore */ });
  });
}
