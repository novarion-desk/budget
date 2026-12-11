// Öffentliche Web-Konfiguration des Firebase-Projekts (Firebase Konsole → Projekteinstellungen → Meine Apps → Web).
// Diese Werte sind nicht geheim; geschützt sind die Daten durch Anmeldung und die Firestore-Regeln (siehe firestore.rules).
// Solange hier null steht, läuft die App ohne Anmeldung wie bisher (nur lokal + Drive).
export const firebaseConfig = {
  apiKey: 'AIzaSyBW5e7UwVtZARDc1VWYxPYSX6pdmJ2FXt4',
  authDomain: 'budget-app-77288.firebaseapp.com',
  projectId: 'budget-app-77288',
  storageBucket: 'budget-app-77288.firebasestorage.app',
  messagingSenderId: '984166753902',
  appId: '1:984166753902:web:cd90247e31cc492a8d687f'
};
// Beispiel:
// export const firebaseConfig = { apiKey: '…', authDomain: '….firebaseapp.com', projectId: '…', appId: '…' };
