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
      launchShowDuration: 3000,
      launchAutoHide: false,
      backgroundColor: '#000000',
      showSpinner: false,
    },
  },
};

export default config;
