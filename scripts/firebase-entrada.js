// Só o que o app usa do Firebase. Para atualizar js/vendor/firebase.js, veja o README.
export { initializeApp } from 'firebase/app';
export { getAuth, connectAuthEmulator, GoogleAuthProvider, signInWithPopup, onAuthStateChanged, signOut } from 'firebase/auth';
export {
  initializeFirestore, connectFirestoreEmulator, persistentLocalCache, persistentMultipleTabManager, collection, doc, query, where,
  onSnapshot, setDoc, writeBatch, waitForPendingWrites, terminate, clearIndexedDbPersistence,
} from 'firebase/firestore';
