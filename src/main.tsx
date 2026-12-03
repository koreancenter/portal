import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Activate preloaded font stylesheet without blocking initial render (CSP-safe)
const preloadedFonts = document.getElementById('kcn-fonts-css') as HTMLLinkElement | null;
if (preloadedFonts) {
  preloadedFonts.rel = 'stylesheet';
}

createRoot(document.getElementById('root')!).render(<App />);

// Register PWA Service Worker natively after idle in production (avoids ES5 workbox-window bundle and critical path delay)
if ('serviceWorker' in navigator) {
  if (import.meta.env.PROD) {
    window.addEventListener(
      'load',
      () => {
        const register = () => {
          navigator.serviceWorker
            .register('/sw.js', { scope: '/' })
            .catch(() => {
              // Ignore registration errors in restricted preview/iframe contexts
            });
        };
        const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => void }).requestIdleCallback;
        if (typeof ric === 'function') {
          ric(register, { timeout: 3000 });
        } else {
          window.setTimeout(register, 1500);
        }
      },
      { once: true }
    );
  } else {
    navigator.serviceWorker
      .getRegistrations()
      .then((registrations) => {
        for (const registration of registrations) {
          registration.unregister().catch(() => {});
        }
      })
      .catch(() => {});
  }
}
