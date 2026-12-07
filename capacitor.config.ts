import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.qiraah.app',
  appName: "Qira'ah",
  webDir: 'dist',
  ios: {
    contentInset: 'never',
    backgroundColor: '#eef2f7',
    allowsLinkPreview: false,
  },
  plugins: {
    StatusBar: {
      style: 'LIGHT',
      overlaysWebView: true,
    },
    SplashScreen: {
      launchShowDuration: 1000,
      launchAutoHide: true,
      backgroundColor: '#eef2f7',
      showSpinner: false,
    },
  },
};

export default config;
