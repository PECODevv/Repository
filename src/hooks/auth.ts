import { useCallback, useEffect, useRef, useState } from 'react';
import {
  GoogleAuthProvider,
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import { auth } from '../firebase';
import type { UserProfile } from '../types/album';
import { TokenExpiredError } from '../utils/authError';

export const SCOPES = [
  'https://www.googleapis.com/auth/drive',
  'https://www.googleapis.com/auth/spreadsheets',
];

// เก็บ Access Token ไว้ในหน่วยความจำเท่านั้น ห้ามใช้ localStorage หรือ sessionStorage
let cachedAccessToken: string | null = null;
let cachedExpiresAt = 0;
let isSigningIn = false;

const TOKEN_REFRESH_BUFFER_MS = 60_000;

function toUserProfile(firebaseUser: User): UserProfile {
  const emailAddress = firebaseUser.email?.trim() ?? '';
  return {
    uid: firebaseUser.uid,
    displayName:
      firebaseUser.displayName?.trim() ||
      (emailAddress ? emailAddress.split('@')[0] : 'ผู้ใช้งาน'),
    emailAddress,
    photoLink: firebaseUser.photoURL ?? undefined,
  };
}

export function useGoogleAuth(companyDomain: string) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [isTokenExpired, setIsTokenExpired] = useState(false);
  const [isAuthenticating, setIsAuthenticating] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const pendingReconnectRef = useRef<Promise<string> | null>(null);

  const clearInMemorySession = useCallback(() => {
    cachedAccessToken = null;
    cachedExpiresAt = 0;
    pendingReconnectRef.current = null;
    setUser(null);
    setNeedsAuth(true);
    setIsTokenExpired(false);
  }, []);

  const markTokenExpired = useCallback(() => {
    cachedAccessToken = null;
    cachedExpiresAt = 0;
    setIsTokenExpired(true);
  }, []);

  // ตั้งเวลาตรวจจับล่วงหน้าเมื่อ Access Token ใกล้หมดอายุ เพื่อแสดงแถบให้ผู้ใช้กดต่ออายุเองโดยไม่โดน Pop-up Blocker
  useEffect(() => {
    if (needsAuth || !cachedAccessToken || cachedExpiresAt <= 0) return;

    const remainingMs = cachedExpiresAt - Date.now() - TOKEN_REFRESH_BUFFER_MS;
    if (remainingMs <= 0) {
      markTokenExpired();
      return;
    }

    const timer = window.setTimeout(() => {
      markTokenExpired();
    }, remainingMs);

    return () => window.clearTimeout(timer);
  }, [needsAuth, isTokenExpired, markTokenExpired]);

  // ตรวจสอบผลลัพธ์กรณีผู้ใช้ล็อกอินแบบ Redirect (เหมาะสำหรับมือถือที่ Pop-up ค้าง)
  useEffect(() => {
    let active = true;
    getRedirectResult(auth)
      .then(async (result) => {
        if (!active || !result) return;
        const credential = GoogleAuthProvider.credentialFromResult(result);
        const accessToken = credential?.accessToken;
        if (!accessToken) {
          setAuthError(
            'ไม่ได้รับสิทธิ์การเข้าถึง Google Drive และ Google Sheets จากบัญชีนี้ กรุณาลองเข้าสู่ระบบอีกครั้ง'
          );
          return;
        }
        const profile = toUserProfile(result.user);
        if (
          companyDomain &&
          !profile.emailAddress
            .toLowerCase()
            .endsWith(`@${companyDomain.toLowerCase()}`)
        ) {
          await signOut(auth).catch(() => {});
          setAuthError(
            `บัญชี ${profile.emailAddress} ไม่สามารถเข้าใช้งานได้ ระบบใช้ได้เฉพาะอีเมลที่ลงท้ายด้วย @${companyDomain} เท่านั้น`
          );
          return;
        }
        cachedAccessToken = accessToken;
        cachedExpiresAt = Date.now() + 55 * 60_000;
        setUser(profile);
        setNeedsAuth(false);
        setIsTokenExpired(false);
        setIsCheckingAuth(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        const code =
          typeof err === 'object' && err !== null && 'code' in err
            ? String((err as { code?: unknown }).code)
            : '';
        if (code === 'auth/unauthorized-domain') {
          setAuthError(
            'โดเมนนี้ยังไม่ได้รับอนุญาตใน Firebase Auth กรุณาตรวจสอบ Authorized domains ใน Firebase Console'
          );
        } else if (err instanceof Error && err.message) {
          setAuthError(err.message);
        }
      });

    return () => {
      active = false;
    };
  }, [companyDomain]);

  useEffect(() => {
    let settled = false;
    const fallbackTimer = window.setTimeout(() => {
      if (!settled) {
        setIsCheckingAuth(false);
      }
    }, 5000);

    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      settled = true;
      window.clearTimeout(fallbackTimer);

      if (firebaseUser) {
        const email = firebaseUser.email?.trim() ?? '';
        if (
          companyDomain &&
          !email.toLowerCase().endsWith(`@${companyDomain.toLowerCase()}`)
        ) {
          await signOut(auth).catch(() => {});
          clearInMemorySession();
          setIsCheckingAuth(false);
          return;
        }

        if (cachedAccessToken) {
          setUser(toUserProfile(firebaseUser));
          setNeedsAuth(false);
          setIsTokenExpired(cachedExpiresAt - Date.now() < TOKEN_REFRESH_BUFFER_MS);
          setIsCheckingAuth(false);
        } else if (!isSigningIn) {
          cachedAccessToken = null;
          cachedExpiresAt = 0;
          setUser(null);
          setNeedsAuth(true);
          setIsTokenExpired(false);
          setIsCheckingAuth(false);
        }
      } else {
        clearInMemorySession();
        setIsCheckingAuth(false);
      }
    });

    return () => {
      window.clearTimeout(fallbackTimer);
      unsubscribe();
    };
  }, [clearInMemorySession, companyDomain]);

  const performPopupSignIn = useCallback(
    async (options?: {
      forceAccountSelect?: boolean;
      loginHint?: string;
    }): Promise<{
      profile: UserProfile;
      accessToken: string;
    }> => {
      const provider = new GoogleAuthProvider();
      for (const scope of SCOPES) {
        provider.addScope(scope);
      }

      const customParams: Record<string, string> = {};
      if (options?.forceAccountSelect) {
        customParams.prompt = 'select_account';
      }
      if (options?.loginHint) {
        customParams.login_hint = options.loginHint;
      }
      if (companyDomain) {
        customParams.hd = companyDomain;
      }
      if (Object.keys(customParams).length > 0) {
        provider.setCustomParameters(customParams);
      }

      isSigningIn = true;
      try {
        const result = await signInWithPopup(auth, provider);
        const credential = GoogleAuthProvider.credentialFromResult(result);
        const accessToken = credential?.accessToken;

        if (!accessToken) {
          throw new Error(
            'ไม่ได้รับสิทธิ์การเข้าถึง Google Drive และ Google Sheets จากบัญชีนี้ กรุณาลองเข้าสู่ระบบอีกครั้งและกดยินยอมสิทธิ์'
          );
        }

        const profile = toUserProfile(result.user);
        if (
          companyDomain &&
          !profile.emailAddress
            .toLowerCase()
            .endsWith(`@${companyDomain.toLowerCase()}`)
        ) {
          await signOut(auth).catch(() => {});
          throw new Error(
            `บัญชี ${profile.emailAddress} ไม่สามารถเข้าใช้งานได้ ระบบใช้ได้เฉพาะอีเมลที่ลงท้ายด้วย @${companyDomain} เท่านั้น กรุณากด "เลือกบัญชี Google อื่น"`
          );
        }

        cachedAccessToken = accessToken;
        cachedExpiresAt = Date.now() + 55 * 60_000;
        setIsTokenExpired(false);
        return { profile, accessToken };
      } finally {
        isSigningIn = false;
      }
    },
    [companyDomain]
  );

  const performLogin = useCallback(
    async (forceAccountSelect = false) => {
      setIsAuthenticating(true);
      setAuthError(null);

      try {
        const { profile } = await performPopupSignIn({ forceAccountSelect });
        setUser(profile);
        setNeedsAuth(false);
        setIsTokenExpired(false);
      } catch (err: unknown) {
        clearInMemorySession();
        const code =
          typeof err === 'object' && err !== null && 'code' in err
            ? String((err as { code?: unknown }).code)
            : '';

        if (code === 'auth/popup-closed-by-user') {
          setAuthError(
            'หน้าต่างเข้าสู่ระบบถูกปิดก่อนเสร็จสิ้น กรุณากดปุ่มเข้าสู่ระบบด้วย Google อีกครั้ง'
          );
        } else if (code === 'auth/popup-blocked') {
          setAuthError(
            'เบราว์เซอร์บล็อกหน้าต่างป๊อปอัป กรุณาอนุญาตป๊อปอัป (Pop-up) สำหรับเว็บไซต์นี้แล้วลองใหม่'
          );
        } else if (code === 'auth/unauthorized-domain') {
          setAuthError(
            'โดเมนนี้ยังไม่ได้รับอนุญาตใน Firebase Auth กรุณาติดต่อผู้ดูแลโปรเจกต์เพื่อเพิ่มโดเมนใน Authorized domains'
          );
        } else {
          setAuthError(
            err instanceof Error
              ? err.message
              : 'ไม่สามารถเข้าสู่ระบบด้วย Google ได้ กรุณาลองใหม่อีกครั้ง'
          );
        }
      } finally {
        setIsAuthenticating(false);
      }
    },
    [clearInMemorySession, performPopupSignIn]
  );

  const login = useCallback(() => performLogin(false), [performLogin]);
  const switchAccount = useCallback(() => performLogin(true), [performLogin]);

  const loginWithRedirect = useCallback(async () => {
    setIsAuthenticating(true);
    setAuthError(null);
    try {
      const provider = new GoogleAuthProvider();
      for (const scope of SCOPES) {
        provider.addScope(scope);
      }
      if (companyDomain) {
        provider.setCustomParameters({ hd: companyDomain });
      }
      await signInWithRedirect(auth, provider);
    } catch (err: unknown) {
      setIsAuthenticating(false);
      setAuthError(
        err instanceof Error
          ? err.message
          : 'ไม่สามารถเปลี่ยนหน้าไปเข้าสู่ระบบด้วย Google ได้ กรุณาลองใหม่อีกครั้ง'
      );
    }
  }, [companyDomain]);

  const cancelLogin = useCallback(() => {
    isSigningIn = false;
    pendingReconnectRef.current = null;
    setIsAuthenticating(false);
    setAuthError(
      'ยกเลิกการเชื่อมต่อแล้ว หากหน้าต่างป๊อปอัปค้างบนมือถือ แนะนำให้กด "เข้าสู่ระบบแบบเปิดหน้าใหม่" ด้านล่าง'
    );
  }, []);

  // ใช้สำหรับการดึง Token แบบอัตโนมัติ (ห้ามเปิด Pop-up เองเพื่อป้องกัน Popup Blocker)
  const getValidToken = useCallback(async (): Promise<string> => {
    if (
      cachedAccessToken &&
      cachedExpiresAt - Date.now() >= TOKEN_REFRESH_BUFFER_MS
    ) {
      return cachedAccessToken;
    }

    markTokenExpired();
    throw new TokenExpiredError();
  }, [markTokenExpired]);

  // ใช้เฉพาะเมื่อผู้ใช้กดปุ่มเองเท่านั้น (เช่น กดต่ออายุสิทธิ์ หรือกดยืนยันอัปโหลด/ลบ)
  const reconnectGoogleAccess = useCallback(async (): Promise<string> => {
    if (pendingReconnectRef.current) {
      return pendingReconnectRef.current;
    }

    setIsAuthenticating(true);
    setAuthError(null);

    const hintEmail = user?.emailAddress || auth.currentUser?.email || undefined;

    const promise = (async () => {
      try {
        const { profile, accessToken } = await performPopupSignIn({
          loginHint: hintEmail,
        });
        setUser(profile);
        setNeedsAuth(false);
        setIsTokenExpired(false);
        return accessToken;
      } catch (err: unknown) {
        const code =
          typeof err === 'object' && err !== null && 'code' in err
            ? String((err as { code?: unknown }).code)
            : '';

        if (code === 'auth/popup-closed-by-user') {
          throw new Error(
            'หน้าต่างยืนยันสิทธิ์ถูกปิดก่อนเสร็จสิ้น กรุณากดปุ่ม "ต่ออายุสิทธิ์ Google Drive" อีกครั้ง'
          );
        }
        if (code === 'auth/popup-blocked') {
          throw new Error(
            'เบราว์เซอร์บล็อกหน้าต่างป๊อปอัป กรุณาอนุญาตป๊อปอัป (Pop-up) สำหรับเว็บไซต์นี้แล้วกดต่ออายุสิทธิ์อีกครั้ง'
          );
        }
        throw err instanceof Error
          ? err
          : new Error('ไม่สามารถต่ออายุสิทธิ์ Google Drive ได้ กรุณาลองใหม่อีกครั้ง');
      } finally {
        pendingReconnectRef.current = null;
        setIsAuthenticating(false);
      }
    })();

    pendingReconnectRef.current = promise;
    return promise;
  }, [performPopupSignIn, user?.emailAddress]);

  // ตรวจสอบก่อนเริ่มงานที่ผู้ใช้กดคลิกเอง (ถ้า Token เหลือน้อยกว่า minValidMs ให้ต่ออายุทันทีใน Click Event นี้)
  const ensureInteractiveToken = useCallback(
    async (minValidMs = TOKEN_REFRESH_BUFFER_MS): Promise<string> => {
      if (cachedAccessToken && cachedExpiresAt - Date.now() >= minValidMs) {
        return cachedAccessToken;
      }
      return reconnectGoogleAccess();
    },
    [reconnectGoogleAccess]
  );

  const logout = useCallback(
    async (reasonMessage?: string) => {
      await signOut(auth).catch(() => {});
      clearInMemorySession();
      setAuthError(reasonMessage ?? null);
    },
    [clearInMemorySession]
  );

  return {
    user,
    isCheckingAuth,
    needsAuth,
    isTokenExpired,
    isAuthenticating,
    authError,
    login,
    loginWithRedirect,
    switchAccount,
    cancelLogin,
    logout,
    getValidToken,
    reconnectGoogleAccess,
    ensureInteractiveToken,
    markTokenExpired,
    clearAuthError: () => setAuthError(null),
  };
}
