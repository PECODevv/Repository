import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  KeyRound,
  Loader2,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  asCreateUser,
  asDeleteUser,
  asListUsers,
  asResetUserPassword,
  type AppsScriptUser,
} from '../services/appsScriptClient';
import { formatThaiDateTime } from '../utils/format';

interface UserManagementModalProps {
  isOpen: boolean;
  currentUsername: string;
  onClose: () => void;
  onTokenExpired?: () => void;
}

export function UserManagementModal({
  isOpen,
  currentUsername,
  onClose,
  onTokenExpired,
}: UserManagementModalProps) {
  const [users, setUsers] = useState<AppsScriptUser[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const [newUsername, setNewUsername] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<'user' | 'admin'>('user');

  const [resetTarget, setResetTarget] = useState<string | null>(null);
  const [resetPasswordValue, setResetPasswordValue] = useState('');

  const loadUsers = useCallback(async () => {
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const list = await asListUsers();
      setUsers(list);
    } catch (err) {
      if (err instanceof Error && err.name === 'TokenExpiredError') {
        onTokenExpired?.();
        return;
      }
      setErrorMessage(
        err instanceof Error ? err.message : 'ไม่สามารถโหลดรายชื่อผู้ใช้งานได้'
      );
    } finally {
      setIsLoading(false);
    }
  }, [onTokenExpired]);

  useEffect(() => {
    if (!isOpen) return;
    void loadUsers();
  }, [isOpen, loadUsers]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSaving) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, isSaving, onClose]);

  if (!isOpen) return null;

  const handleCreateUser = async (event: FormEvent) => {
    event.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    const normalized = newUsername.trim().toLowerCase();
    if (!/^[a-z0-9._-]{3,40}$/.test(normalized)) {
      setErrorMessage(
        'ชื่อผู้ใช้ต้องยาว 3-40 ตัวอักษร ใช้เฉพาะภาษาอังกฤษตัวเล็ก ตัวเลข จุด (.) ขีดล่าง (_) หรือขีดกลาง (-)'
      );
      return;
    }
    if (newPassword.length < 8) {
      setErrorMessage('รหัสผ่านต้องมีความยาวอย่างน้อย 8 ตัวอักษร');
      return;
    }

    setIsSaving(true);
    try {
      const created = await asCreateUser({
        username: normalized,
        displayName: newDisplayName.trim() || normalized,
        role: newRole,
        password: newPassword,
      });
      setUsers((prev) =>
        [...prev, created].sort((a, b) => a.username.localeCompare(b.username))
      );
      setNewUsername('');
      setNewDisplayName('');
      setNewPassword('');
      setNewRole('user');
      setSuccessMessage(`เพิ่มบัญชี "${created.username}" เรียบร้อยแล้ว`);
    } catch (err) {
      if (err instanceof Error && err.name === 'TokenExpiredError') {
        onTokenExpired?.();
        return;
      }
      setErrorMessage(
        err instanceof Error ? err.message : 'ไม่สามารถเพิ่มผู้ใช้งานได้'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmResetPassword = async (username: string) => {
    setErrorMessage(null);
    setSuccessMessage(null);
    if (resetPasswordValue.length < 8) {
      setErrorMessage('รหัสผ่านใหม่ต้องมีความยาวอย่างน้อย 8 ตัวอักษร');
      return;
    }
    setIsSaving(true);
    try {
      await asResetUserPassword(username, resetPasswordValue);
      setResetTarget(null);
      setResetPasswordValue('');
      setSuccessMessage(`เปลี่ยนรหัสผ่านของ "${username}" เรียบร้อยแล้ว`);
    } catch (err) {
      if (err instanceof Error && err.name === 'TokenExpiredError') {
        onTokenExpired?.();
        return;
      }
      setErrorMessage(
        err instanceof Error ? err.message : 'ไม่สามารถรีเซ็ตรหัสผ่านได้'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteUser = async (username: string) => {
    setErrorMessage(null);
    setSuccessMessage(null);
    setIsSaving(true);
    try {
      await asDeleteUser(username);
      setUsers((prev) => prev.filter((u) => u.username !== username));
      setSuccessMessage(`ลบบัญชี "${username}" ออกจากระบบเรียบร้อยแล้ว`);
    } catch (err) {
      if (err instanceof Error && err.name === 'TokenExpiredError') {
        onTokenExpired?.();
        return;
      }
      setErrorMessage(
        err instanceof Error ? err.message : 'ไม่สามารถลบบัญชีผู้ใช้งานได้'
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="user-management-title"
      onClick={() => {
        if (!isSaving) onClose();
      }}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-[#1E40AF]">
              <Users className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="user-management-title"
                className="font-display text-base font-bold text-slate-900"
              >
                จัดการบัญชีผู้ใช้งาน
              </h2>
              <p className="text-xs text-slate-500">
                สร้างบัญชีและรีเซ็ตรหัสผ่านให้พนักงานเข้าสู่ระบบด้วย User / Pass
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isSaving}
            onClick={onClose}
            aria-label="ปิดหน้าต่างจัดการผู้ใช้งาน"
            className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-6">
          {errorMessage && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-900"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
          )}

          {successMessage && (
            <div
              role="status"
              className="flex items-center gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
              <span>{successMessage}</span>
            </div>
          )}

          {/* ฟอร์มเพิ่มผู้ใช้งานใหม่ */}
          <form
            onSubmit={handleCreateUser}
            className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4"
          >
            <h3 className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
              <UserPlus className="h-3.5 w-3.5 text-[#1E40AF]" aria-hidden="true" />
              เพิ่มผู้ใช้งานใหม่
            </h3>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <input
                type="text"
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
                placeholder="Username (เช่น somchai)"
                disabled={isSaving}
                className="min-h-10 rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#1E40AF] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1E40AF]"
              />
              <input
                type="text"
                value={newDisplayName}
                onChange={(e) => setNewDisplayName(e.target.value)}
                placeholder="ชื่อแสดงผล (เช่น สมชาย แผนกช่าง)"
                disabled={isSaving}
                className="min-h-10 rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#1E40AF] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1E40AF]"
              />
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="รหัสผ่านเริ่มต้น (อย่างน้อย 8 ตัว)"
                disabled={isSaving}
                className="min-h-10 rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#1E40AF] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1E40AF]"
              />
              <div className="flex gap-2">
                <select
                  value={newRole}
                  onChange={(e) =>
                    setNewRole(e.target.value === 'admin' ? 'admin' : 'user')
                  }
                  disabled={isSaving}
                  aria-label="สิทธิ์ผู้ใช้งาน"
                  className="min-h-10 flex-1 rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-[#1E40AF] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1E40AF]"
                >
                  <option value="user">ผู้ใช้งานทั่วไป</option>
                  <option value="admin">ผู้ดูแลระบบ</option>
                </select>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-lg bg-[#1E40AF] px-3.5 text-xs font-semibold text-white hover:bg-[#1E3A8A] disabled:opacity-50"
                >
                  {isSaving ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  เพิ่มบัญชี
                </button>
              </div>
            </div>
          </form>

          {/* รายชื่อผู้ใช้งาน */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-700">
                รายชื่อผู้ใช้งานทั้งหมด ({users.length})
              </h3>
            </div>

            {isLoading ? (
              <div className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white py-10 text-xs text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin text-[#1E40AF]" aria-hidden="true" />
                กำลังโหลดรายชื่อ...
              </div>
            ) : (
              <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
                {users.map((u) => {
                  const isSelf =
                    u.username.toLowerCase() === currentUsername.toLowerCase();
                  const isResetting = resetTarget === u.username;

                  return (
                    <li key={u.username} className="space-y-2.5 p-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-slate-900">
                            {u.displayName}{' '}
                            <span className="text-xs font-normal text-slate-500">
                              ({u.username})
                            </span>
                          </p>
                          <p className="mt-0.5 text-[11px] text-slate-500">
                            สิทธิ์:{' '}
                            <span
                              className={
                                u.role === 'admin'
                                  ? 'font-semibold text-[#1E40AF]'
                                  : 'font-medium text-slate-700'
                              }
                            >
                              {u.role === 'admin' ? 'ผู้ดูแลระบบ' : 'ผู้ใช้งานทั่วไป'}
                            </span>
                            {u.createdAt && (
                              <>
                                {' · '}สร้างเมื่อ{' '}
                                {formatThaiDateTime(u.createdAt)}
                              </>
                            )}
                            {isSelf && ' · บัญชีของคุณ'}
                          </p>
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isSaving}
                            onClick={() => {
                              setResetTarget(isResetting ? null : u.username);
                              setResetPasswordValue('');
                            }}
                            className="inline-flex min-h-8 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                          >
                            <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                            รีเซ็ตรหัส
                          </button>

                          {!isSelf && (
                            <button
                              type="button"
                              disabled={isSaving}
                              onClick={() => void handleDeleteUser(u.username)}
                              aria-label={`ลบบัญชี ${u.username}`}
                              className="flex h-8 w-8 items-center justify-center rounded-md text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-40"
                            >
                              <Trash2 className="h-4 w-4" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </div>

                      {isResetting && (
                        <div className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 p-2.5">
                          <input
                            type="password"
                            value={resetPasswordValue}
                            onChange={(e) =>
                              setResetPasswordValue(e.target.value)
                            }
                            placeholder="ตั้งรหัสผ่านใหม่ (อย่างน้อย 8 ตัวอักษร)"
                            disabled={isSaving}
                            className="min-h-9 min-w-44 flex-1 rounded-md border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-[#1E40AF] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1E40AF]"
                          />
                          <button
                            type="button"
                            disabled={isSaving}
                            onClick={() =>
                              void handleConfirmResetPassword(u.username)
                            }
                            className="min-h-9 rounded-md bg-[#1E40AF] px-3 text-xs font-semibold text-white hover:bg-[#1E3A8A] disabled:opacity-50"
                          >
                            บันทึกรหัสใหม่
                          </button>
                          <button
                            type="button"
                            disabled={isSaving}
                            onClick={() => {
                              setResetTarget(null);
                              setResetPasswordValue('');
                            }}
                            className="min-h-9 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-600 hover:bg-slate-100"
                          >
                            ยกเลิก
                          </button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        <div className="flex items-center justify-end border-t border-slate-200 bg-slate-50 px-6 py-3.5">
          <button
            type="button"
            disabled={isSaving}
            onClick={onClose}
            className="min-h-9 rounded-lg border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
          >
            ปิดหน้าต่าง
          </button>
        </div>
      </div>
    </div>
  );
}
