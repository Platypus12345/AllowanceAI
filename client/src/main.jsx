import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import './index.css';
import registerServiceWorker from './registerServiceWorker';

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

// Replaces the one-line registration vite-plugin-pwa injects, which never reloads
// when a new worker takes over — so every release was visible only on the SECOND
// page load. See registerServiceWorker.js.
registerServiceWorker();
