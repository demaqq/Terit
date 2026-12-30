import { Capacitor, registerPlugin } from '@capacitor/core';
import firebaseConfig from '../../firebase-applet-config.json';

/**
 * Google sign-in inside the installed apps. The website's popup cannot work there: Google blocks
 * its page in app windows, and a page opened outside the app cannot report back to it. Each app
 * gets a Google ID token its own way, and Firebase accepts that directly.
 */
declare global {
  interface Window {
    teritDesktop?: { signInWithGoogle: () => Promise<{ idToken?: string; code?: string; message?: string }> };
  }
}

const GoogleSignIn = registerPlugin<{ signIn(options: { webClientId: string }): Promise<{ idToken: string }> }>('GoogleSignIn');

export type NativeApp = 'android' | 'desktop' | null;
export const nativeApp = (): NativeApp =>
  window.teritDesktop ? 'desktop' : Capacitor.getPlatform() === 'android' ? 'android' : null;

/** Rejects with an error whose `code` is 'cancelled', 'restarted', 'no-account', 'not-configured' or 'failed'. */
export async function getGoogleIdToken(): Promise<string> {
  if (window.teritDesktop) {
    const result = await window.teritDesktop.signInWithGoogle();
    if (result.idToken) return result.idToken;
    throw Object.assign(new Error(result.message || 'Google sign-in failed'), { code: result.code || 'failed' });
  }
  return (await GoogleSignIn.signIn({ webClientId: firebaseConfig.oAuthClientId })).idToken;
}
