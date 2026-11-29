import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { registerNotificationServiceWorker } from './utils/sound';

void registerNotificationServiceWorker();

createRoot(document.getElementById('root')!).render(<App />);
