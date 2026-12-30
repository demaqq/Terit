// Runs in the Terit window before the app. It exposes one thing to the app: starting Google
// sign-in in the normal web browser (see main.cjs). Nothing else from Node or Electron is reachable.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('teritNative', {
  platform: 'electron',
  googleSignIn: () => ipcRenderer.invoke('terit:google-sign-in'),
});
