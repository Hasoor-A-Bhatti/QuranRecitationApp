import { registerPlugin } from '@capacitor/core';

/** ios/App/App/NativeAuthPlugin.swift. Rejections carry a `code`: cancelled, entitlement_missing, ... */
interface NativeAuthPlugin {
  signInWithWebProvider(options: { url: string; callbackScheme: string }): Promise<{ callbackUrl: string }>;
  signInWithApple(options: { nonce: string }): Promise<{
    identityToken: string;
    authorizationCode?: string;
    email?: string;
    fullName: { givenName?: string; familyName?: string };
  }>;
  getSessionToken(): Promise<{ token?: string }>;
  setSessionToken(options: { token: string }): Promise<void>;
  clearSessionToken(): Promise<void>;
}

export const NativeAuth = registerPlugin<NativeAuthPlugin>('NativeAuth');
