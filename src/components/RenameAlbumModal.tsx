import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Pencil, X } from 'lucide-react';
import type { AlbumItem } from '../types/album';

interface RenameAlbumModalProps {
  album: AlbumItem | null;
  isBusy: boolean;
  onConfirm: (newName: string) => void;
  onCancel: () => void;
}

export function RenameAlbumModal({
  album,
  isBusy,
  onConfirm,
  onCancel,
}: RenameAlbumModalProps) {
  const [nameInput, setNameInput] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!album) {
      setNameInput('');
      return;
    }
    setNameInput(album.name);
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 30);
    return () => window.clearTimeout(timer);
  }, [album]);

  useEffect(() => {
    if (!album) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isBusy) {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [album, isBusy, onCancel]);

  if (!album) return null;

  const trimmedName = nameInput.trim();
  const canSubmit = !isBusy && trimmedName.length > 0 && trimmedName !== album.name;

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!canSubmit) return;
    onConfirm(trimmedName);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="rename-modal-title"
      onClick={() => {
        if (!isBusy) onCancel();
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-slate-900 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-[#1E40AF]">
              <Pencil className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h3
                id="rename-modal-title"
                className="font-display text-lg font-semibold text-slate-900"
              >
                แก้ไขชื่อโฟลเดอร์
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-500">
                ชื่อโฟลเดอร์ใน Google Drive จะถูกอัปเดตทันทีพร้อมบันทึก Log ลง Google Sheets
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isBusy}
            onClick={onCancel}
            aria-label="ปิดหน้าต่างแก้ไขชื่อโฟลเดอร์"
            className="rounded-lg p-2 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-5">
          <label
            htmlFor="rename-album-input"
            className="block text-sm font-medium text-slate-900"
          >
            ชื่อโฟลเดอร์ใหม่
          </label>
          <input
            ref={inputRef}
            id="rename-album-input"
            type="text"
            disabled={isBusy}
            value={nameInput}
            onChange={(e) => setNameInput(e.target.value)}
            placeholder="ระบุชื่อโฟลเดอร์"
            className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1E40AF] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1E40AF] disabled:cursor-not-allowed disabled:bg-slate-50"
          />
        </div>

        <div className="mt-6 flex items-center justify-end gap-3">
          <button
            type="button"
            disabled={isBusy}
            onClick={onCancel}
            className="min-h-10 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            ยกเลิก
          </button>
          <button
            type="submit"
            disabled={!canSubmit}
            className="min-h-10 rounded-lg bg-[#1E40AF] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#1E3A8A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {isBusy ? 'กำลังบันทึกชื่อใหม่...' : 'บันทึกชื่อใหม่'}
          </button>
        </div>
      </form>
    </div>
  );
}
