import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import AdminPage from './Admin';
import SharePage from './components/SharePage';
import { initTheme } from './lib/theme';
import './styles.css';

initTheme();

function Root() {
  const [hash, setHash] = React.useState(window.location.hash);
  React.useEffect(() => {
    const onChange = () => setHash(window.location.hash);
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  // 公开分享页：#/share/<token>（无需登录）
  const shareMatch = /^#\/share\/([\w-]+)$/.exec(hash);
  if (shareMatch) return <SharePage token={shareMatch[1]} />;
  if (hash.startsWith('#/admin')) return <AdminPage />;
  return <App />;
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>,
);

// PWA：仅 Web 生产环境注册 Service Worker（Tauri 与 Vite dev server 下跳过）
if (import.meta.env.PROD && !('__TAURI_INTERNALS__' in window) && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => { /* 注册失败不影响使用 */ });
  });
}
