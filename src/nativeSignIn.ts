// The page the Windows app opens in the normal web browser (see electron/main.cjs). It signs in
// with Google here, where Google allows it, and hands the Google tokens back to the Terit app
// through the app's own local server. The browser itself stays signed out of Terit.
import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, connectAuthEmulator, inMemoryPersistence, setPersistence, signInWithPopup, signOut } from 'firebase/auth';
import liveFirebaseConfig from '../firebase-applet-config.json';

const msg = document.getElementById('msg')!;
const go = document.getElementById('go') as HTMLButtonElement;
const params = new URLSearchParams(location.hash.slice(1));
const nonce = params.get('n') || '';

function say(text: string, kind: 'ok' | 'err' | '' = '') {
  msg.textContent = text;
  msg.className = kind;
}

async function handBack(idToken: string | null, accessToken: string | null) {
  const res = await fetch('/__terit-native-auth', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ nonce, idToken, accessToken }),
  });
  if (!res.ok) throw new Error(res.status === 410 ? 'expired' : `status ${res.status}`);
}

const emulatorHost = (import.meta.env.VITE_FIREBASE_EMULATOR as string | undefined) || '';

if (!/^[a-f0-9]{32,}$/.test(nonce)) {
  go.hidden = true;
  say('Open this page from the Terit app: press "Continue with Google" there.', 'err');
} else {
  go.addEventListener('click', async () => {
    go.disabled = true;
    say('Signing in…');
    try {
      let idToken: string | null = null;
      let accessToken: string | null = null;
      const testUser = emulatorHost ? params.get('testUser') : null;
      if (testUser) {
        // Emulator test builds only: a made-up Google account that the Auth emulator accepts.
        idToken = JSON.stringify({ sub: testUser, email: `${testUser}@example.com`, email_verified: true, name: testUser });
      } else {
        const config = emulatorHost ? { ...liveFirebaseConfig, projectId: 'demo-terit', apiKey: 'demo-api-key', authDomain: 'demo-terit.firebaseapp.com' } : liveFirebaseConfig;
        const auth = getAuth(initializeApp(config));
        if (emulatorHost) connectAuthEmulator(auth, `http://${emulatorHost}:9099`, { disableWarnings: true });
        await setPersistence(auth, inMemoryPersistence);
        const provider = new GoogleAuthProvider();
        provider.setCustomParameters({ prompt: 'select_account' });
        const result = await signInWithPopup(auth, provider);
        const credential = GoogleAuthProvider.credentialFromResult(result);
        idToken = credential?.idToken ?? null;
        accessToken = credential?.accessToken ?? null;
        await signOut(auth).catch(() => {});
      }
      await handBack(idToken, accessToken);
      go.hidden = true;
      say('Signed in. You can close this tab and go back to Terit.', 'ok');
    } catch (e: any) {
      go.disabled = false;
      const code = e?.code || e?.message || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') say('Sign-in was cancelled. Press the button to try again.', 'err');
      else if (code === 'auth/unauthorized-domain') say('This computer address is not yet allowed to sign in to Terit. The Terit owner needs to add 127.0.0.1 in Firebase > Authentication > Settings > Authorized domains.', 'err');
      else if (code === 'expired') say('This sign-in page has expired. Go back to Terit and press "Continue with Google" again.', 'err');
      else say('Unable to sign in. Please try again.', 'err');
      console.error('Terit browser sign-in failed:', code);
    }
  });
}
