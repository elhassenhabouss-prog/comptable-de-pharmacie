import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';
import {markNeedRefresh, markOfflineReady, setUpdateHandler} from './utils/pwaUpdate';

// Updates are never applied automatically (no surprise reload during data entry):
// the app shows a "new version available" banner and the user decides.
const updateSW = registerSW({
  immediate: true,
  onNeedRefresh() {
    markNeedRefresh();
  },
  onOfflineReady() {
    markOfflineReady();
  },
  onRegisteredSW(_url, registration) {
    if (!registration) return;
    // Check for a new version every hour while the app stays open.
    setInterval(() => {
      if (navigator.onLine) void registration.update().catch(() => undefined);
    }, 60 * 60 * 1000);
  },
});
setUpdateHandler(updateSW);

createRoot(document.getElementById('root')!).render(<App />);
