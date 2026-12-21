import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Eye,
  EyeOff,
  KeyRound,
  Link2,
  Loader2,
  LogIn,
  ShieldCheck,
} from 'lucide-react';
import { extractGoogleResourceId } from '../config/env';
import {
  fetchAppsScriptStatus,
  isValidAppsScriptUrlQuiet,
  loginWithAppsScript,
  setupAppsScriptAdmin,
  type AppsScriptAuthResponse,
} from '../services/appsScriptClient';

interface AppsScriptLoginPanelProps {
  defaultScriptUrl: string;
  defaultDriveFolderId: string;
  defaultLogSheetId: string;
  onAuthenticated: (auth: AppsScriptAuthResponse, scriptUrl: string) => void;
}

export function AppsScriptLoginPanel({
  defaultScriptUrl,
  defaultDriveFolderId,
  defaultLogSheetId,
  onAuthenticated,
}: AppsScriptLoginPanelProps) {
  const [scriptUrl, setScriptUrl] = useState(defaultScriptUrl);
  const [appliedUrl, setAppliedUrl] = useState(defaultScriptUrl);
  const [showUrlConfig, setShowUrlConfig] = useState(!defaultScriptUrl);

  const [isCheckingStatus, setIsCheckingStatus] = useState(false);
  const [needsSetup, setNeedsSetup] = useState<boolean | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);

  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [driveFolderInput, setDriveFolderInput] = useState(defaultDriveFolderId);
  const [logSheetInput, setLogSheetInput] = useState(defaultLogSheetId);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    const trimmed = appliedUrl.trim();
    if (!trimmed || !isValidAppsScriptUrlQuiet(trimmed)) {
      setNeedsSetup(null);
      return;
    }

    let cancelled = false;
    setIsCheckingStatus(true);
    setStatusError(null);

    fetchAppsScriptStatus(trimmed)
      .then((res) => {
        if (cancelled) return;
        setNeedsSetup(res.needsSetup);
      })
      .catch((err) => {
        if (cancelled) return;
        setNeedsSetup(null);
        setStatusError(
          err instanceof Error
            ? err.message
            : 'ไม่สามารถตรวจสอบสถานะระบบหลังบ้านได้'
        );
      })
      .finally(() => {
        if (!cancelled) {
          setIsCheckingStatus(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [appliedUrl]);

  const handleApplyUrl = (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    setStatusError(null);
    const trimmed = scriptUrl.trim();
    if (!isValidAppsScriptUrlQuiet(trimmed)) {
      setStatusError(
        'กรุณาใส่ Web App URL ที่ขึ้นต้นด้วย https://script.google.com/macros/s/.../exec'
      );
      return;
    }
    setAppliedUrl(trimmed);
  };

  const handleLoginSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);

    if (!appliedUrl.trim() || !isValidAppsScriptUrlQuiet(appliedUrl.trim())) {
      setFormError('กรุณาตั้งค่าลิงก์หลังบ้าน (Apps Script URL) ก่อนเข้าสู่ระบบ');
      setShowUrlConfig(true);
      return;
    }
    if (!username.trim() || !password) {
      setFormError('กรุณากรอกชื่อผู้ใช้และรหัสผ่านให้ครบถ้วน');
      return;
    }

    setIsSubmitting(true);
    try {
      const auth = await loginWithAppsScript(
        appliedUrl.trim(),
        username.trim(),
        password
      );
      onAuthenticated(auth, appliedUrl.trim());
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : 'เข้าสู่ระบบไม่สำเร็จ กรุณาตรวจสอบชื่อผู้ใช้และรหัสผ่าน'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSetupAdminSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);

    const normalizedUser = username.trim().toLowerCase();
    if (!/^[a-z0-9._-]{3,40}$/.test(normalizedUser)) {
      setFormError(
        'ชื่อผู้ใช้ต้องยาว 3-40 ตัวอักษร ใช้เฉพาะภาษาอังกฤษตัวเล็ก ตัวเลข จุด (.) ขีดล่าง (_) หรือขีดกลาง (-)'
      );
      return;
    }
    if (password.length < 8) {
      setFormError('รหัสผ่านต้องมีความยาวอย่างน้อย 8 ตัวอักษร');
      return;
    }
    if (password !== confirmPassword) {
      setFormError('รหัสผ่านและช่องยืนยันรหัสผ่านไม่ตรงกัน');
      return;
    }

    const driveFolderId = extractGoogleResourceId(driveFolderInput);
    const logSheetId = extractGoogleResourceId(logSheetInput);
    if (!driveFolderId || !logSheetId) {
      setFormError(
        'กรุณากรอกลิงก์หรือรหัส Google Drive Folder ID และ Google Sheet Log ID'
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const auth = await setupAppsScriptAdmin(appliedUrl.trim(), {
        username: normalizedUser,
        displayName: displayName.trim() || normalizedUser,
        password,
        driveFolderId,
        logSheetId,
      });
      onAuthenticated(auth, appliedUrl.trim());
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : 'ไม่สามารถสร้างบัญชีผู้ดูแลระบบครั้งแรกได้'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
      {needsSetup ? (
        <form onSubmit={handleSetupAdminSubmit} className="space-y-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-[#1E40AF]">
              <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                ตั้งค่าบัญชีผู้ดูแลระบบครั้งแรก
              </h2>
              <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
                ยังไม่พบผู้ใช้งานในระบบ กรุณาสร้างบัญชีผู้ดูแลระบบและระบุโฟลเดอร์กลางเพื่อเริ่มใช้งาน
              </p>
            </div>
          </div>

          {formError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-900"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
              <span>{formError}</span>
            </div>
          )}

          <div>
            <label
              htmlFor="as-setup-username"
              className="block text-xs font-semibold text-slate-700"
            >
              ชื่อผู้ใช้ผู้ดูแลระบบ (Username)
            </label>
            <input
              id="as-setup-username"
              type="text"
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="เช่น admin"
              className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1E40AF] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1E40AF]"
            />
          </div>

          <div>
            <label
              htmlFor="as-setup-displayname"
              className="block text-xs font-semibold text-slate-700"
            >
              ชื่อที่แสดงในประวัติ (Display Name)
            </label>
            <input
              id="as-setup-displayname"
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="เช่น ฝ่ายไอที"
              className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1E40AF] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1E40AF]"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="as-setup-password"
                className="block text-xs font-semibold text-slate-700"
              >
                รหัสผ่าน (8+ ตัวอักษร)
              </label>
              <input
                id="as-setup-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 focus:border-[#1E40AF] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1E40AF]"
              />
            </div>

            <div>
              <label
                htmlFor="as-setup-confirm"
                className="block text-xs font-semibold text-slate-700"
              >
                ยืนยันรหัสผ่าน
              </label>
              <input
                id="as-setup-confirm"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 focus:border-[#1E40AF] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1E40AF]"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="as-setup-folder"
              className="block text-xs font-semibold text-slate-700"
            >
              ลิงก์หรือรหัสโฟลเดอร์ Google Drive หลัก
            </label>
            <input
              id="as-setup-folder"
              type="text"
              value={driveFolderInput}
              onChange={(e) => setDriveFolderInput(e.target.value)}
              placeholder="วางลิงก์ https://drive.google.com/drive/folders/..."
              className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1E40AF] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1E40AF]"
            />
          </div>

          <div>
            <label
              htmlFor="as-setup-sheet"
              className="block text-xs font-semibold text-slate-700"
            >
              ลิงก์หรือรหัส Google Sheet Log
            </label>
            <input
              id="as-setup-sheet"
              type="text"
              value={logSheetInput}
              onChange={(e) => setLogSheetInput(e.target.value)}
              placeholder="วางลิงก์ https://docs.google.com/spreadsheets/d/..."
              className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1E40AF] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1E40AF]"
            />
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#1E40AF] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#1E3A8A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                กำลังตั้งค่าระบบ...
              </>
            ) : (
              <>
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                สร้างบัญชีผู้ดูแลและเริ่มใช้งาน
              </>
            )}
          </button>
        </form>
      ) : (
        <form onSubmit={handleLoginSubmit} className="space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-[#1E40AF]">
              <KeyRound className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                เข้าสู่ระบบด้วย User / Pass
              </h2>
              <p className="text-xs text-slate-500">
                ไม่ต้องใช้อีเมล Google เข้าได้ทันทีทั้งมือถือและคอมพิวเตอร์
              </p>
            </div>
          </div>

          {formError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-900"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
              <span>{formError}</span>
            </div>
          )}

          {statusError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
              <span>{statusError}</span>
            </div>
          )}

          <div>
            <label
              htmlFor="as-login-username"
              className="block text-xs font-semibold text-slate-700"
            >
              ชื่อผู้ใช้ (Username)
            </label>
            <input
              id="as-login-username"
              type="text"
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="กรอกชื่อผู้ใช้ที่ได้รับจากผู้ดูแลระบบ"
              disabled={isSubmitting}
              className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1E40AF] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1E40AF] disabled:bg-slate-50"
            />
          </div>

          <div>
            <label
              htmlFor="as-login-password"
              className="block text-xs font-semibold text-slate-700"
            >
              รหัสผ่าน (Password)
            </label>
            <div className="relative mt-1">
              <input
                id="as-login-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="กรอกรหัสผ่าน"
                disabled={isSubmitting}
                className="min-h-11 w-full rounded-lg border border-slate-300 bg-white py-2 pr-11 pl-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1E40AF] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1E40AF] disabled:bg-slate-50"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'}
                className="absolute top-1/2 right-2 -translate-y-1/2 rounded-md p-2 text-slate-400 hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1E40AF]"
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={isSubmitting || isCheckingStatus}
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#1E40AF] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#1E3A8A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                กำลังตรวจสอบ...
              </>
            ) : isCheckingStatus ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                กำลังเชื่อมต่อระบบหลังบ้าน...
              </>
            ) : (
              <>
                <LogIn className="h-4 w-4" aria-hidden="true" />
                เข้าสู่ระบบ
              </>
            )}
          </button>
        </form>
      )}

      {/* ส่วนตั้งค่า Apps Script URL */}
      <div className="mt-5 border-t border-slate-100 pt-3.5">
        <button
          type="button"
          onClick={() => setShowUrlConfig((prev) => !prev)}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 transition-colors hover:text-[#1E40AF]"
        >
          <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
          {showUrlConfig
            ? 'ซ่อนการตั้งค่าลิงก์หลังบ้าน (Apps Script URL)'
            : 'ตั้งค่าลิงก์หลังบ้าน (Apps Script URL)'}
        </button>

        {showUrlConfig && (
          <form onSubmit={handleApplyUrl} className="mt-3 space-y-2.5">
            <p className="text-[11px] leading-relaxed text-slate-500">
              นำ Web App URL จาก Google Apps Script (ลงท้ายด้วย{' '}
              <code className="rounded bg-slate-100 px-1 py-0.5 text-slate-700">
                /exec
              </code>
              ) มาวางที่นี่เพื่อเชื่อมต่อ หรือใส่ถาวรในไฟล์{' '}
              <code className="rounded bg-slate-100 px-1 py-0.5 text-slate-700">
                .env
              </code>{' '}
              ชื่อ{' '}
              <code className="rounded bg-slate-100 px-1 py-0.5 text-slate-700">
                VITE_APPS_SCRIPT_URL
              </code>
            </p>
            <div className="flex gap-2">
              <input
                type="url"
                value={scriptUrl}
                onChange={(e) => setScriptUrl(e.target.value)}
                placeholder="https://script.google.com/macros/s/.../exec"
                aria-label="ลิงก์ Google Apps Script Web App URL"
                className="min-h-10 min-w-0 flex-1 rounded-lg border border-slate-300 bg-slate-50 px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#1E40AF] focus:bg-white focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1E40AF]"
              />
              <button
                type="submit"
                disabled={isCheckingStatus}
                className="min-h-10 shrink-0 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
              >
                เชื่อมต่อ
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
