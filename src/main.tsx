import { Capacitor } from '@capacitor/core';
import { SplashScreen } from '@capacitor/splash-screen';
import { StatusBar, Style } from '@capacitor/status-bar';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { AppErrorBoundary } from './components/AppErrorBoundary';
import './index.css';

if (Capacitor.isNativePlatform()) {
  const saved = (() => {
    try {
      return window.localStorage.getItem('qiraah-theme');
    } catch {
      return null;
    }
  })();
  StatusBar.setStyle({ style: saved === 'light' ? Style.Light : Style.Dark }).catch(() => {});
  SplashScreen.hide().catch(() => {});
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </StrictMode>
);
