import { createRoot } from 'react-dom/client';
import './tokens.css';
import './app.css';
import { App } from './App.tsx';
import { Fallback } from './shell/Fallback.tsx';

createRoot(document.getElementById('app')!).render(<Fallback><App /></Fallback>);

if (import.meta.env.PROD && window.isSecureContext && 'serviceWorker' in navigator) {
    void navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch(() => {
        // Private browsing or site policy may disable workers. Online play remains available.
    });
}
