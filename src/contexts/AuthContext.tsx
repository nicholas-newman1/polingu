import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { signInWithPopup, signOut as firebaseSignOut, onAuthStateChanged } from 'firebase/auth';
import type { User } from 'firebase/auth';
import { auth, googleProvider } from '../lib/firebase';
import { getCachedUser, getDataOwner, setCachedUser, setDataOwner } from '../lib/cachedAuth';
import { clearUserData } from '../lib/offlineDb/userSync';
import { isOnline, overConnection } from '../lib/connection';
import { useIsOnline } from '../hooks/useIsOnline';

interface AuthContextType {
  user: User | null;
  loading: boolean;
  isAdmin: boolean;
  /**
   * Whether it is still unknown if the user is an admin; `isAdmin` is false until then. After
   * a reload the remembered user is shown at once, before Firebase has confirmed the session.
   */
  checkingAdmin: boolean;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextType | null>(null);

function getInitialState(): { user: User | null; loading: boolean } {
  const cached = getCachedUser();
  if (cached) {
    return {
      user: { uid: cached.uid, email: cached.email } as User,
      loading: false,
    };
  }
  return { user: null, loading: true };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const initial = getInitialState();
  const [user, setUser] = useState<User | null>(initial.user);
  const [loading, setLoading] = useState(initial.loading);
  // Null until checked. Offline it can't be, and Firebase may take long to say so.
  const [isAdmin, setIsAdmin] = useState<boolean | null>(() => (isOnline() ? null : false));
  /** Who still has to be checked, because there was no connection to do it over. */
  const uncheckedUserRef = useRef<User | null>(null);

  const checkAdmin = useCallback(async (firebaseUser: User) => {
    uncheckedUserRef.current = firebaseUser;
    let admin = false;
    try {
      const { claims } = await overConnection(() => firebaseUser.getIdTokenResult());
      admin = !!claims.admin;
      if (uncheckedUserRef.current === firebaseUser) uncheckedUserRef.current = null;
    } catch {
      // Checked again once the connection is back.
    }
    if (auth.currentUser?.uid === firebaseUser.uid) setIsAdmin(admin);
  }, []);

  const isConnected = useIsOnline();
  useEffect(() => {
    if (isConnected && uncheckedUserRef.current) void checkAdmin(uncheckedUserRef.current);
  }, [isConnected, checkAdmin]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      if (firebaseUser) {
        // Data cached for another account (left behind when Firebase ended that
        // session without the app's sign-out) must never be shown to or
        // uploaded into this one. The same account keeps its unsynced changes.
        const owner = getDataOwner();
        if (owner && owner !== firebaseUser.uid) await clearUserData();
        setDataOwner(firebaseUser.uid);
      }
      setCachedUser(firebaseUser);
      setUser(firebaseUser);

      if (firebaseUser) {
        await checkAdmin(firebaseUser);
      } else {
        uncheckedUserRef.current = null;
        setIsAdmin(false);
      }

      setLoading(false);
    });

    return unsubscribe;
  }, [checkAdmin]);

  const signInWithGoogle = async () => {
    await signInWithPopup(auth, googleProvider);
  };

  const signOut = async () => {
    await firebaseSignOut(auth);
    await clearUserData();
    setDataOwner(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        isAdmin: isAdmin === true,
        checkingAdmin: isAdmin === null,
        signInWithGoogle,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuthContext() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuthContext must be used within an AuthProvider');
  }
  return context;
}
