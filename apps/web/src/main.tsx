import { createRoot } from 'react-dom/client';
import './tokens.css';
import './app.css';
import { App } from './App.tsx';
import { Fallback } from './shell/Fallback.tsx';

createRoot(document.getElementById('app')!).render(<Fallback><App /></Fallback>);
