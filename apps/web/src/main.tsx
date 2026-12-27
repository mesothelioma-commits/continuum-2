import { createRoot } from 'react-dom/client';
import { PROTOCOL } from '@cn2/contracts';

function App() {
    return <main><h1>Continuum</h1><p>Protocol {PROTOCOL.major}.{PROTOCOL.minor}</p></main>;
}
createRoot(document.getElementById('app')!).render(<App />);
