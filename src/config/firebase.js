import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  browserLocalPersistence,
  setPersistence,
} from 'firebase/auth';
import { getDatabase } from 'firebase/database';

export const firebaseConfig = {
  apiKey: 'AIzaSyA3nqvLXVD9HO4CWmEzaOJwLVW7ueoDerg',
  authDomain: 'craftsite-e7780.firebaseapp.com',
  databaseURL: 'https://craftsite-e7780-default-rtdb.firebaseio.com',
  projectId: 'craftsite-e7780',
  storageBucket: 'craftsite-e7780.firebasestorage.app',
  messagingSenderId: '485026058661',
  appId: '1:485026058661:web:3fa5070236cee1c574984c',
  measurementId: 'G-Y9JPTD07VY',
};

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);
setPersistence(auth, browserLocalPersistence).catch(() => {
  // Ignore persistence fallback issues in restricted iframe contexts
});
const db = getDatabase(app);

export { app, auth, db };
