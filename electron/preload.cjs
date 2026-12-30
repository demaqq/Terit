// The only thing the web app can ask of the Windows shell: start Google sign-in.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('teritDesktop', {
  signInWithGoogle: () => ipcRenderer.invoke('terit:google-sign-in'),
});
