// Google sign-in for the web app, the Android app and the Windows app.
//
// The web app keeps using Firebase's popup. The installed apps cannot: Google refuses sign-in
// inside an app's WebView, and Electron hands the popup to the normal browser, which then has
// no way to report back. So:
// - Android asks the phone's own Google account picker (Credential Manager, see
//   android/app/src/main/java/com/terit/app/GoogleSignInPlugin.java) for a Google ID token.
// - Windows opens the normal web browser on a small Terit page served by the app itself
//   (native-sign-in.html), which signs in there and hands the Google tokens back to the app.
// Both end with signInWithCredential, so Firebase sees an ordinary Google sign-in.
import { registerPlugin, Capacitor } from '@capacitor/core';
import { Auth, AuthProvider, GoogleAuthProvider, signInWithCredential, signInWithPopup, UserCredential } from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export type AppPlatform = 'web' | 'android' | 'windows';

interface TeritNativeBridge {
  platform: 'electron';
  googleSignIn(): Promise<{ idToken?: string | null; accessToken?: string | null }>;
}

interface TestGoogleUser {
  sub: string;
  email: string;
  name?: string;
}

declare global {
  interface Window {
    teritNative?: TeritNativeBridge;
    /** Only read in builds made for the Firebase emulator (VITE_FIREBASE_EMULATOR). */
    __TERIT_TEST_GOOGLE_USER__?: TestGoogleUser;
  }
}

interface GoogleSignInPlugin {
  signIn(options: { serverClientId: string }): Promise<{ idToken: string }>;
}

const GoogleSignIn = registerPlugin<GoogleSignInPlugin>('TeritGoogleSignIn');

export function appPlatform(): AppPlatform {
  if (typeof window !== 'undefined' && window.teritNative?.platform === 'electron') return 'windows';
  if (Capacitor.getPlatform() === 'android') return 'android';
  return 'web';
}

/** An error shaped like Firebase's, so the existing toasts (cancelled, failed) still apply. */
function authError(code: string, message: string, cause?: unknown) {
  const err = new Error(message) as Error & { code: string; cause?: unknown };
  err.code = code;
  err.cause = cause;
  return err;
}

export async function signInWithGoogleOnThisDevice(auth: Auth, provider: AuthProvider): Promise<UserCredential> {
  const platform = appPlatform();

  // Emulator test builds only: the app's tests sign in as a made-up Google account, which the
  // Firebase Auth emulator accepts. Real builds never contain this branch.
  // (Windows test builds go through the browser page instead, to test that hand-over too.)
  if (import.meta.env.VITE_FIREBASE_EMULATOR && platform !== 'windows' && window.__TERIT_TEST_GOOGLE_USER__) {
    const u = window.__TERIT_TEST_GOOGLE_USER__;
    const fake = JSON.stringify({ sub: u.sub, email: u.email, email_verified: true, name: u.name || u.email });
    return signInWithCredential(auth, GoogleAuthProvider.credential(fake));
  }

  if (platform === 'android') {
    let idToken: string;
    try {
      ({ idToken } = await GoogleSignIn.signIn({ serverClientId: firebaseConfig.oAuthClientId }));
    } catch (e: any) {
      const code = e?.code === 'CANCELLED' ? 'auth/popup-closed-by-user' : e?.code === 'NO_CREDENTIAL' ? 'auth/no-google-account' : 'auth/native-google-failed';
      throw authError(code, e?.message || 'Google sign-in failed on this phone', e);
    }
    return signInWithCredential(auth, GoogleAuthProvider.credential(idToken));
  }

  if (platform === 'windows') {
    let tokens: { idToken?: string | null; accessToken?: string | null };
    try {
      tokens = await window.teritNative!.googleSignIn();
    } catch (e: any) {
      const cancelled = /cancel|timed out|closed/i.test(String(e?.message || ''));
      throw authError(cancelled ? 'auth/popup-closed-by-user' : 'auth/native-google-failed', e?.message || 'Browser sign-in failed', e);
    }
    if (!tokens?.idToken && !tokens?.accessToken) throw authError('auth/native-google-failed', 'No Google token came back');
    return signInWithCredential(auth, GoogleAuthProvider.credential(tokens.idToken ?? null, tokens.accessToken ?? null));
  }

  return signInWithPopup(auth, provider);
}
