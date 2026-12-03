import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import './ui/styles.css';
import { registerServiceWorker } from './pwa/registerServiceWorker';
import { createUpdateService } from './pwa/updates';

const root = document.getElementById('root');
if (!root) throw new Error('#root element missing');

// Created once per page (not inside React, so StrictMode's double rendering does not create two)
const updates = createUpdateService();

createRoot(root).render(
  <StrictMode>
    <App updates={updates} />
  </StrictMode>,
);

registerServiceWorker();
