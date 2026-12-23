import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  const win = window as Window & { __photoArchiveUploading?: boolean };
  const hadController = Boolean(navigator.serviceWorker.controller);
  let hasReloaded = false;
  let pendingReload = false;

  const triggerReload = () => {
    if (hasReloaded) return;
    if (win.__photoArchiveUploading) {
      pendingReload = true;
      return;
    }
    hasReloaded = true;
    window.location.reload();
  };

  window.addEventListener('photo-archive-upload-idle', () => {
    if (pendingReload) {
      pendingReload = false;
      triggerReload();
    }
  });

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) return;
    triggerReload();
  });

  window.addEventListener('load', () => {
    navigator.serviceWorker.getRegistrations().then((registrations) => {
      for (const reg of registrations) {
        void reg.update();
      }
    });
  });
}

createRoot(document.getElementById('root')!).render(<App />);
