import { mount } from 'svelte';
import '../shared/panel.css';
import { createStory } from '../shared/story-client.ts';
import App from './App.svelte';

const story = createStory();
mount(App, { target: document.getElementById('app')!, props: { story } });
story.start();
