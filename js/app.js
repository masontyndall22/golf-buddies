// Entry point: register the service worker, wire pages, load data.
// Add a new page: import its init function and call it below, before initNav().
import { APP_NAME } from './config.js';
import { $ } from './dom.js';
import { initNav } from './nav.js';
import { load } from './state.js';
import { initList } from './pages/list.js';
import { initAdd } from './pages/add.js';
import { initAlerts } from './pages/alerts.js';
import { initSettings } from './pages/settings.js';

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

$('app-name').textContent = APP_NAME;

initList();
initAdd();
initSettings();
initAlerts();
initNav();
load();

// Refresh when the app comes back to the foreground (common on phones).
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') load(); });

// A tapped notification, or a push while the app is open, should show the newest data.
navigator.serviceWorker?.addEventListener('message', () => load());
