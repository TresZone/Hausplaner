import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import './ui/styles.css';
import { channelAtStart, channelsAvailable, CURRENT_CHANNEL, markStarted } from './pwa/channel';
import { registerServiceWorker } from './pwa/registerServiceWorker';
import { applyTheme } from './pwa/themeColor';
import { createUpdateService } from './pwa/updates';
import { installKeyboardViewport } from './pwa/keyboardViewport';
import { installViewportGuard } from './pwa/viewportGuard';
import { loadTheme } from './ui/preferences';

const root = document.getElementById('root');
if (!root) throw new Error('#root element missing');

// Colour mode first: the very first frame of the app must already be dark when dark mode is on
// (otherwise it flashes light for a moment when opening the app)
applyTheme(loadTheme());

// Phones: the page must never stay scrolled (e.g. after rotating the phone), see viewportGuard.ts
installViewportGuard(window, document);
// Phones: dialogs shrink above the on-screen keyboard, so their buttons stay reachable, see keyboardViewport.ts
installKeyboardViewport(window, document);

// Created once per page (not inside React, so StrictMode's double rendering does not create two)
const updates = createUpdateService();

const start = () => {
  createRoot(root).render(
    <StrictMode>
      <App updates={updates} />
    </StrictMode>,
  );
  registerServiceWorker();
  if (CURRENT_CHANNEL === 'beta') setTimeout(markStarted, 3000);
};

// The installed app opens the stable version; whoever chose the beta in the settings goes on to it
if (CURRENT_CHANNEL === 'stable' && channelsAvailable()) {
  void channelAtStart().then((address) => {
    if (address) window.location.replace(address);
    else start();
  });
} else start();
