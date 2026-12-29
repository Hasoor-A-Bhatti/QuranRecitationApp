import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.minnatussamee.app',
  appName: 'Minnatus Samee',
  webDir: 'dist',
  ios: {
    contentInset: 'never',
    backgroundColor: '#f5f7fb',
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
      backgroundColor: '#f5f7fb',
      showSpinner: false,
    },
  },
};

export default config;
