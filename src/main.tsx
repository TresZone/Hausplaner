import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import './ui/styles.css';
import { registerServiceWorker } from './pwa/registerServiceWorker';
import { createUpdateService } from './pwa/updates';
import { installViewportGuard } from './pwa/viewportGuard';

const root = document.getElementById('root');
if (!root) throw new Error('#root element missing');

// Phones: the page must never stay scrolled (e.g. after rotating the phone), see viewportGuard.ts
installViewportGuard(window, document);

// Created once per page (not inside React, so StrictMode's double rendering does not create two)
const updates = createUpdateService();

createRoot(root).render(
  <StrictMode>
    <App updates={updates} />
  </StrictMode>,
);

registerServiceWorker();
