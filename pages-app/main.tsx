import React from 'react';
import {createRoot} from 'react-dom/client';
import App from './App';
import {AuthGate, serverMode} from './auth';
import '../app/globals.css';
import './pages.css';
// En Cloudflare (serverMode) toda la aplicación queda detrás del login; en GitHub Pages es la versión pública de ejemplo.
createRoot(document.getElementById('root')!).render(<React.StrictMode>{serverMode ? <AuthGate>{(user, logout) => <App user={user} onLogout={logout} />}</AuthGate> : <App />}</React.StrictMode>);
