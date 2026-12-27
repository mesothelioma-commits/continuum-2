import { createRoot } from 'react-dom/client';
import '../shared/panel.css';
import { createStory } from '../shared/story-client.ts';
import { App } from './App.tsx';

const story = createStory();
createRoot(document.getElementById('app')!).render(<App story={story} />);
story.start();
