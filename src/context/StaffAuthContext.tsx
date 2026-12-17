import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { Session, User } from '@supabase/supabase-js';
import {
  completeInvitedStaffActivation,
  completeStaffPasswordReset,
  fetchStaffProfileAndRole,
  getCurrentStaffAuth,
  isSupabaseConfigured,
  requestStaffPasswordReset,
  signInStaff,
  signOutStaff,
  subscribeToStaffAuthChanges,
  SupabaseServiceError,
  validateStaffProfile,
  verifyStaffActivationToken,
} from '../services';
import {
  StaffAccessDenial,
  StaffAuthResult,
  StaffLoginCredentials,
  StaffProfile,
} from '../types/auth';
import { DatabaseStaffRole, StaffRole } from '../types/staff';

interface StaffAuthContextValue {
  session: Session | null;
  user: User | null;
  profile: StaffProfile | null;
  role: StaffRole | null;
  databaseRole: DatabaseStaffRole | null;
  accessDenial: StaffAccessDenial | null;
  isRecoverySession: boolean;
  isInvitedSession: boolean;
  isConfigured: boolean;
  isLoading: boolean;
  isSubmitting: boolean;
  error: string | null;
  clearError: () => void;
  signIn: (credentials: StaffLoginCredentials) => Promise<StaffAuthResult>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  requestPasswordReset: (email: string) => Promise<void>;
  completePasswordReset: (newPassword: string) => Promise<void>;
  completeAccountActivation: (newPassword: string) => Promise<void>;
}

const StaffAuthContext = createContext<StaffAuthContextValue | null>(null);

interface StaffAuthProviderProps {
  children: ReactNode;
}

export function StaffAuthProvider({ children }: StaffAuthProviderProps) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<StaffProfile | null>(null);
  const [role, setRole] = useState<StaffRole | null>(null);
  const [databaseRole, setDatabaseRole] = useState<DatabaseStaffRole | null>(null);
  const [accessDenial, setAccessDenial] = useState<StaffAccessDenial | null>(null);
  const [isRecoverySession, setIsRecoverySession] = useState<boolean>(false);
  const [isInvitedSession, setIsInvitedSession] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(isSupabaseConfigured);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const clearError = useCallback(() => {
    setError(null);
  }, []);

  const applyAuthResult = useCallback((result: StaffAuthResult) => {
    setSession(result.session);
    setUser(result.user);
    setProfile(result.profile);
    setRole(result.role);
    setDatabaseRole(result.databaseRole);
    setAccessDenial(null);
  }, []);

  const clearAuthState = useCallback(() => {
    setSession(null);
    setUser(null);
    setProfile(null);
    setRole(null);
    setDatabaseRole(null);
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setIsLoading(false);
      return;
    }

    let isMounted = true;

    async function bootstrapSession() {
      setIsLoading(true);
      try {
        const isOnActivateRoute =
          typeof window !== 'undefined' &&
          window.location.pathname === '/staff/activate-account';

        // Direct token_hash activation links (?token_hash=...&type=invite|recovery)
        // bypass Supabase Site URL redirects, PKCE hash conflicts, and email prefetching.
        if (isOnActivateRoute && typeof window !== 'undefined') {
          const searchParams = new URLSearchParams(window.location.search);
          const tokenHash = searchParams.get('token_hash');
          const rawType = searchParams.get('type');
          if (tokenHash) {
            const verifyType = rawType === 'recovery' ? 'recovery' : 'invite';
            const verified = await verifyStaffActivationToken(tokenHash, verifyType);
            // Strip single-use token_hash from browser address bar once verified
            window.history.replaceState({}, document.title, '/staff/activate-account');
            if (!isMounted) {
              return;
            }
            setSession(verified.session);
            setUser(verified.user);
            setProfile(null);
            setRole(null);
            setDatabaseRole(null);
            setIsInvitedSession(true);
            setAccessDenial(null);
            setError(null);
            return;
          }
        }

        const { auth, denial, isInvitedSession: invited } = await getCurrentStaffAuth({
          preserveInvitedSession: isOnActivateRoute,
        });
        if (!isMounted) {
          return;
        }
        if (invited) {
          setSession(auth.session);
          setUser(auth.user);
          setProfile(null);
          setRole(null);
          setDatabaseRole(null);
          setIsInvitedSession(true);
          setAccessDenial(denial);
          setError(null);
        } else if (denial) {
          setIsInvitedSession(false);
          clearAuthState();
          setAccessDenial(denial);
          setError(denial.message);
        } else {
          setIsInvitedSession(false);
          applyAuthResult(auth);
          setError(null);
        }
      } catch (err) {
        if (isMounted) {
          setIsInvitedSession(false);
          clearAuthState();
          setError(
            err instanceof Error
              ? err.message
              : 'Unable to verify existing staff session.'
          );
        }
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    }

    void bootstrapSession();

    const unsubscribe = subscribeToStaffAuthChanges((event, nextSession) => {
      if (!isMounted) {
        return;
      }

      if (event === 'PASSWORD_RECOVERY') {
        setIsRecoverySession(true);
        setSession(nextSession);
        setUser(nextSession?.user ?? null);
        return;
      }

      if (event === 'SIGNED_OUT' || !nextSession) {
        setIsRecoverySession(false);
        setIsInvitedSession(false);
        clearAuthState();
        return;
      }

      const isOnActivateRoute =
        typeof window !== 'undefined' &&
        window.location.pathname === '/staff/activate-account';

      if (event === 'SIGNED_IN' && isOnActivateRoute && nextSession) {
        setSession(nextSession);
        setUser(nextSession.user);
        setIsInvitedSession(true);
        setError(null);
        return;
      }

      if (event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') {
        // Do not sign out an invited user while they are actively completing
        // password setup + RPC activation on /staff/activate-account.
        if (isOnActivateRoute) {
          setSession(nextSession);
          setUser(nextSession.user);
          return;
        }

        void fetchStaffProfileAndRole(nextSession.user)
          .then((resolvedProfile) => {
            if (!isMounted) {
              return;
            }
            const validation = validateStaffProfile(resolvedProfile);
            if (!validation.valid) {
              clearAuthState();
              setAccessDenial(validation.denial);
              setError(validation.denial?.message ?? 'Staff access denied.');
              void signOutStaff();
              return;
            }
            setSession(nextSession);
            setUser(nextSession.user);
            setProfile(resolvedProfile);
            setRole(resolvedProfile.role);
            setDatabaseRole(resolvedProfile.databaseRole);
            setAccessDenial(null);
          })
          .catch((err) => {
            if (isMounted) {
              setError(
                err instanceof Error
                  ? err.message
                  : 'Unable to refresh authorized staff profile.'
              );
            }
          });
      }
    });

    return () => {
      isMounted = false;
      unsubscribe();
    };
  }, [applyAuthResult, clearAuthState]);

  const signIn = useCallback(
    async (credentials: StaffLoginCredentials): Promise<StaffAuthResult> => {
      setIsSubmitting(true);
      setError(null);
      setAccessDenial(null);
      try {
        const result = await signInStaff(credentials);
        setIsRecoverySession(false);
        applyAuthResult(result);
        return result;
      } catch (err) {
        const message =
          err instanceof SupabaseServiceError || err instanceof Error
            ? err.message
            : 'Unable to complete staff sign-in.';
        setError(message);
        throw err;
      } finally {
        setIsSubmitting(false);
      }
    },
    [applyAuthResult]
  );

  const signOut = useCallback(async (): Promise<void> => {
    setIsSubmitting(true);
    setError(null);
    try {
      await signOutStaff();
      setIsRecoverySession(false);
      setAccessDenial(null);
      clearAuthState();
    } catch (err) {
      const message =
        err instanceof SupabaseServiceError || err instanceof Error
          ? err.message
          : 'Unable to complete sign-out.';
      setError(message);
      throw err;
    } finally {
      setIsSubmitting(false);
    }
  }, [clearAuthState]);

  const refreshProfile = useCallback(async (): Promise<void> => {
    if (!user) {
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      const resolvedProfile = await fetchStaffProfileAndRole(user);
      const validation = validateStaffProfile(resolvedProfile);
      if (!validation.valid) {
        await signOutStaff();
        clearAuthState();
        setAccessDenial(validation.denial);
        setError(validation.denial?.message ?? 'Staff access denied.');
        return;
      }
      setProfile(resolvedProfile);
      setRole(resolvedProfile.role);
      setDatabaseRole(resolvedProfile.databaseRole);
      setAccessDenial(null);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to refresh staff profile.'
      );
    } finally {
      setIsLoading(false);
    }
  }, [user, clearAuthState]);

  const requestPasswordReset = useCallback(async (email: string): Promise<void> => {
    setIsSubmitting(true);
    setError(null);
    try {
      await requestStaffPasswordReset(email);
    } catch (err) {
      const message =
        err instanceof SupabaseServiceError || err instanceof Error
          ? err.message
          : 'Unable to send password recovery email.';
      setError(message);
      throw err;
    } finally {
      setIsSubmitting(false);
    }
  }, []);

  const completePasswordReset = useCallback(
    async (newPassword: string): Promise<void> => {
      setIsSubmitting(true);
      setError(null);
      try {
        await completeStaffPasswordReset(newPassword);
        setIsRecoverySession(false);
        setAccessDenial(null);
        clearAuthState();
      } catch (err) {
        const message =
          err instanceof SupabaseServiceError || err instanceof Error
            ? err.message
            : 'Unable to update staff password.';
        setError(message);
        throw err;
      } finally {
        setIsSubmitting(false);
      }
    },
    [clearAuthState]
  );

  const completeAccountActivation = useCallback(
    async (newPassword: string): Promise<void> => {
      setIsSubmitting(true);
      setError(null);
      try {
        await completeInvitedStaffActivation(newPassword);
        setIsInvitedSession(false);
        setIsRecoverySession(false);
        setAccessDenial(null);
        clearAuthState();
      } catch (err) {
        const message =
          err instanceof SupabaseServiceError || err instanceof Error
            ? err.message
            : 'Unable to activate your staff account.';
        setError(message);
        throw err;
      } finally {
        setIsSubmitting(false);
      }
    },
    [clearAuthState]
  );

  const value = useMemo<StaffAuthContextValue>(
    () => ({
      session,
      user,
      profile,
      role,
      databaseRole,
      accessDenial,
      isRecoverySession,
      isInvitedSession,
      isConfigured: isSupabaseConfigured,
      isLoading,
      isSubmitting,
      error,
      clearError,
      signIn,
      signOut,
      refreshProfile,
      requestPasswordReset,
      completePasswordReset,
      completeAccountActivation,
    }),
    [
      session,
      user,
      profile,
      role,
      databaseRole,
      accessDenial,
      isRecoverySession,
      isInvitedSession,
      isLoading,
      isSubmitting,
      error,
      clearError,
      signIn,
      signOut,
      refreshProfile,
      requestPasswordReset,
      completePasswordReset,
      completeAccountActivation,
    ]
  );

  return (
    <StaffAuthContext.Provider value={value}>
      {children}
    </StaffAuthContext.Provider>
  );
}

export function useStaffAuth(): StaffAuthContextValue {
  const context = useContext(StaffAuthContext);
  if (!context) {
    throw new Error('useStaffAuth must be used within a StaffAuthProvider.');
  }
  return context;
}
