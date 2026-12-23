import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { AlertCircle, ImagePlus, Trash2, Upload, X } from 'lucide-react';
import type { AppEnvConfig } from '../config/env';
import {
  asCreateFolder,
  asLogUploadBatch,
  asUploadPhoto,
  MAX_APPS_SCRIPT_UPLOAD_BYTES,
} from '../services/appsScriptClient';
import {
  createAlbumFolder,
  resumableUploadFile,
  type TokenProvider,
} from '../services/drive';
import { appendLogRows } from '../services/sheets';
import type {
  AlbumItem,
  SheetLogEntry,
  UploadFileProgress,
  UserProfile,
} from '../types/album';
import { isTokenExpiredError } from '../utils/authError';
import {
  formatDefaultAlbumName,
  formatFileSize,
  isHeicFile,
  resolveImageMimeType,
  validateSelectedFiles,
} from '../utils/format';

interface UploadModalProps {
  isOpen: boolean;
  targetAlbum?: AlbumItem | null;
  user: UserProfile;
  env: AppEnvConfig;
  getValidToken: TokenProvider;
  ensureInteractiveToken: (minValidMs?: number) => Promise<string>;
  isAppsScriptMode?: boolean;
  onTokenExpired?: () => void;
  onClose: () => void;
  onUploadComplete: (
    album: AlbumItem,
    uploadedCount: number,
    isExistingAlbum: boolean
  ) => void;
}

function buildUploadBatchLogEntry(
  user: UserProfile,
  album: AlbumItem,
  uploadedFiles: Array<{ id: string; name: string }>
): SheetLogEntry {
  const count = uploadedFiles.length;
  if (count === 1) {
    return {
      timestampIso: new Date().toISOString(),
      userName: user.displayName,
      userEmail: user.emailAddress,
      action: 'อัปโหลด',
      albumName: album.name,
      fileName: uploadedFiles[0].name,
      fileId: uploadedFiles[0].id,
    };
  }

  const previewNames = uploadedFiles
    .slice(0, 3)
    .map((f) => f.name)
    .join(', ');
  const remaining = count - 3;
  const summaryName =
    remaining > 0
      ? `${count} รูป (${previewNames} และอีก ${remaining} ไฟล์)`
      : `${count} รูป (${previewNames})`;

  return {
    timestampIso: new Date().toISOString(),
    userName: user.displayName,
    userEmail: user.emailAddress,
    action: 'อัปโหลด',
    albumName: album.name,
    fileName: summaryName,
    fileId: album.id,
  };
}

export function UploadModal({
  isOpen,
  targetAlbum = null,
  user,
  env,
  getValidToken,
  ensureInteractiveToken,
  isAppsScriptMode = false,
  onTokenExpired,
  onClose,
  onUploadComplete,
}: UploadModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [albumNameInput, setAlbumNameInput] = useState('');
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [skippedNotice, setSkippedNotice] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [progress, setProgress] = useState<UploadFileProgress | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isUploading) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isUploading, onClose]);

  useEffect(() => {
    if (!isUploading) return;

    const win = window as Window & { __photoArchiveUploading?: boolean };
    win.__photoArchiveUploading = true;

    const prevHtmlOverscroll = document.documentElement.style.overscrollBehaviorY;
    const prevBodyOverscroll = document.body.style.overscrollBehaviorY;
    document.documentElement.style.overscrollBehaviorY = 'none';
    document.body.style.overscrollBehaviorY = 'none';

    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      win.__photoArchiveUploading = false;
      document.documentElement.style.overscrollBehaviorY = prevHtmlOverscroll;
      document.body.style.overscrollBehaviorY = prevBodyOverscroll;
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.dispatchEvent(new CustomEvent('photo-archive-upload-idle'));
    };
  }, [isUploading]);

  const resetAndClose = () => {
    if (isUploading) return;
    setAlbumNameInput('');
    setSelectedFiles([]);
    setSkippedNotice(null);
    setErrorMessage(null);
    setProgress(null);
    onClose();
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (!files || files.length === 0) return;

    const maxBytes = isAppsScriptMode
      ? MAX_APPS_SCRIPT_UPLOAD_BYTES
      : undefined;
    const maxLabel = isAppsScriptMode ? '25 MB' : '50 MB';
    const { validFiles, skippedCount, skippedReasons } = validateSelectedFiles(
      files,
      maxBytes
    );

    setErrorMessage(null);
    if (skippedCount > 0) {
      const preview = skippedReasons.slice(0, 3).join(', ');
      const suffix =
        skippedReasons.length > 3
          ? ` และอีก ${skippedReasons.length - 3} ไฟล์`
          : '';
      setSkippedNotice(
        `ข้ามไฟล์ที่ไม่ผ่านเงื่อนไขจำนวน ${skippedCount} ไฟล์ (${preview}${suffix}) — รองรับเฉพาะ JPG, PNG, WebP, GIF, HEIC/HEIF ขนาดไม่เกิน ${maxLabel} และไม่ใช่ไฟล์ว่าง`
      );
    } else {
      setSkippedNotice(null);
    }

    if (validFiles.length > 0) {
      setSelectedFiles((prev) => {
        const existingKeys = new Set(
          prev.map((f) => `${f.name}::${f.size}::${f.lastModified}`)
        );
        const deduped = validFiles.filter(
          (f) => !existingKeys.has(`${f.name}::${f.size}::${f.lastModified}`)
        );
        return [...prev, ...deduped];
      });
    }

    event.target.value = '';
  };

  const removeFileAt = (index: number) => {
    if (isUploading) return;
    setSelectedFiles((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleStartUpload = async () => {
    if (selectedFiles.length === 0 || isUploading) return;

    const finalAlbumName =
      albumNameInput.trim() || formatDefaultAlbumName(user.displayName);

    setIsUploading(true);
    setErrorMessage(null);

    const isExistingAlbum = Boolean(targetAlbum);
    const uploadedFiles: Array<{ id: string; name: string }> = [];
    let createdAlbum: AlbumItem | null = targetAlbum ?? null;

    try {
      // ตรวจสอบให้มั่นใจว่า Token มีเวลาเหลือพอ (อย่างน้อย 5 นาที) เฉพาะโหมด Google OAuth
      if (!isAppsScriptMode) {
        await ensureInteractiveToken(5 * 60_000);
      }

      for (let i = 0; i < selectedFiles.length; i++) {
        const sourceFile = selectedFiles[i];
        let uploadBlob: Blob = sourceFile;
        let uploadFileName = sourceFile.name;
        let uploadMimeType = resolveImageMimeType(sourceFile);

        // แปลงไฟล์ HEIC/HEIF เป็น JPEG คุณภาพ 0.9 ด้วย dynamic import เฉพาะเมื่อจำเป็น
        if (isHeicFile(sourceFile)) {
          setProgress({
            currentIndex: i + 1,
            totalFiles: selectedFiles.length,
            currentFileName: sourceFile.name,
            filePercent: 0,
            phase: 'converting',
          });

          try {
            const heicModule = await import('heic2any');
            const heic2any = heicModule.default;
            const converted = await heic2any({
              blob: sourceFile,
              toType: 'image/jpeg',
              quality: 0.9,
            });
            const jpegBlob = Array.isArray(converted) ? converted[0] : converted;
            if (!jpegBlob || jpegBlob.size === 0) {
              throw new Error('ไฟล์ผลลัพธ์ว่างเปล่า');
            }
            uploadBlob = jpegBlob;
            uploadMimeType = 'image/jpeg';
            uploadFileName = sourceFile.name.replace(/\.hei[cf]$/i, '.jpg');
            if (uploadFileName === sourceFile.name) {
              uploadFileName = `${sourceFile.name}.jpg`;
            }
          } catch (convertErr) {
            const reason =
              convertErr instanceof Error ? convertErr.message : '';
            throw new Error(
              `ไม่สามารถแปลงไฟล์ HEIC/HEIF ชื่อ "${sourceFile.name}" เป็น JPEG ได้${
                reason ? ` (${reason})` : ''
              } ระบบจึงหยุดการอัปโหลด กรุณาตรวจสอบไฟล์หรือแปลงเป็น JPG ก่อนอัปโหลดใหม่`
            );
          }
        }

        // สร้างโฟลเดอร์อัลบั้มใหม่ใน Google Drive ครั้งเดียวเมื่อไฟล์แรกพร้อมส่ง
        if (!createdAlbum) {
          setProgress({
            currentIndex: i + 1,
            totalFiles: selectedFiles.length,
            currentFileName: uploadFileName,
            filePercent: 0,
            phase: 'creating_album',
          });

          if (isAppsScriptMode) {
            const created = await asCreateFolder({
              parentFolderId: env.driveFolderId,
              name: finalAlbumName,
            });
            createdAlbum = created.album;
          } else {
            createdAlbum = await createAlbumFolder(
              getValidToken,
              env.driveFolderId,
              finalAlbumName
            );
          }
        }

        setProgress({
          currentIndex: i + 1,
          totalFiles: selectedFiles.length,
          currentFileName: uploadFileName,
          filePercent: isAppsScriptMode ? 35 : 0,
          phase: 'uploading',
        });

        let uploaded: { id: string; name: string };
        if (isAppsScriptMode) {
          uploaded = await asUploadPhoto({
            albumId: createdAlbum.id,
            fileName: uploadFileName,
            mimeType: uploadMimeType,
            blob: uploadBlob,
          });
          setProgress({
            currentIndex: i + 1,
            totalFiles: selectedFiles.length,
            currentFileName: uploadFileName,
            filePercent: 100,
            phase: 'uploading',
          });
        } else {
          uploaded = await resumableUploadFile(
            getValidToken,
            createdAlbum.id,
            uploadBlob,
            uploadFileName,
            uploadMimeType,
            (percent) => {
              setProgress({
                currentIndex: i + 1,
                totalFiles: selectedFiles.length,
                currentFileName: uploadFileName,
                filePercent: percent,
                phase: 'uploading',
              });
            }
          );
        }

        uploadedFiles.push({
          id: uploaded.id,
          name: uploaded.name || uploadFileName,
        });
      }

      if (uploadedFiles.length > 0 && createdAlbum) {
        setProgress({
          currentIndex: selectedFiles.length,
          totalFiles: selectedFiles.length,
          currentFileName: '',
          filePercent: 100,
          phase: 'logging',
        });
        if (isAppsScriptMode) {
          await asLogUploadBatch({
            albumId: createdAlbum.id,
            albumName: createdAlbum.name,
            files: uploadedFiles,
          });
        } else {
          await appendLogRows(getValidToken, env.logSheetId, [
            buildUploadBatchLogEntry(user, createdAlbum, uploadedFiles),
          ]);
        }
      }

      const completedAlbum = createdAlbum!;
      const count = uploadedFiles.length;

      setAlbumNameInput('');
      setSelectedFiles([]);
      setSkippedNotice(null);
      setProgress(null);
      setIsUploading(false);
      onUploadComplete(completedAlbum, count, isExistingAlbum);
    } catch (err) {
      if (isTokenExpiredError(err)) {
        onTokenExpired?.();
      }

      // หากล้มเหลวกลางทาง ให้บันทึก Log สรุป 1 แถวเฉพาะรูปที่อัปโหลดสำเร็จแล้วไว้เสมอ
      let logStatusNote = '';
      if (
        uploadedFiles.length > 0 &&
        createdAlbum &&
        !isTokenExpiredError(err)
      ) {
        try {
          if (isAppsScriptMode) {
            await asLogUploadBatch({
              albumId: createdAlbum.id,
              albumName: createdAlbum.name,
              files: uploadedFiles,
            });
          } else {
            await appendLogRows(getValidToken, env.logSheetId, [
              buildUploadBatchLogEntry(user, createdAlbum, uploadedFiles),
            ]);
          }
          logStatusNote = ` (บันทึก Log สำหรับรูปที่สำเร็จแล้วจำนวน ${uploadedFiles.length} รูปเรียบร้อย)`;
        } catch (sheetErr) {
          const sheetMsg =
            sheetErr instanceof Error ? sheetErr.message : 'ไม่ทราบสาเหตุ';
          logStatusNote = ` และไม่สามารถบันทึก Log ของ ${uploadedFiles.length} รูปที่สำเร็จได้ (${sheetMsg})`;
        }
      }

      const baseMsg =
        err instanceof Error
          ? err.message
          : 'เกิดข้อผิดพลาดระหว่างการอัปโหลด กรุณาลองใหม่อีกครั้ง';
      setErrorMessage(`${baseMsg}${logStatusNote}`);
      setIsUploading(false);
    }
  };

  if (!isOpen) return null;

  const defaultAlbumPlaceholder = formatDefaultAlbumName(user.displayName);

  const phaseText = (() => {
    if (!progress) return '';
    if (progress.phase === 'converting') {
      return `กำลังแปลงไฟล์ HEIC เป็น JPEG (${progress.currentIndex}/${progress.totalFiles}): ${progress.currentFileName}`;
    }
    if (progress.phase === 'creating_album') {
      return 'กำลังสร้างโฟลเดอร์ใหม่ใน Google Drive...';
    }
    if (progress.phase === 'logging') {
      return 'กำลังบันทึก Log ลง Google Sheets...';
    }
    return `กำลังบันทึกภาพที่ ${progress.currentIndex} จาก ${progress.totalFiles} (${progress.filePercent}%) — ${progress.currentFileName}`;
  })();

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="upload-modal-title"
      onClick={resetAndClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* ส่วนหัว Modal */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-white px-6 py-4 text-slate-900">
          <div className="min-w-0 pr-3">
            <h2
              id="upload-modal-title"
              className="font-display truncate text-lg font-semibold"
            >
              {targetAlbum
                ? `เพิ่มภาพเข้าโฟลเดอร์ "${targetAlbum.name}"`
                : 'สร้างโฟลเดอร์ใหม่และบันทึกภาพ'}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {targetAlbum
                ? 'ภาพที่เลือกจะถูกบันทึกเข้าไปในโฟลเดอร์นี้โดยตรงและบันทึก Log ลง Google Sheets'
                : 'ทุกครั้งที่บันทึกภาพ ระบบจะสร้างโฟลเดอร์ใหม่ในคลังกลางโดยอัตโนมัติ'}
            </p>
          </div>
          <button
            type="button"
            disabled={isUploading}
            onClick={resetAndClose}
            aria-label="ปิดหน้าต่างบันทึกภาพ"
            className="shrink-0 rounded-lg p-2 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* เนื้อหาฟอร์ม */}
        <div className="flex-1 space-y-5 overflow-y-auto p-6">
          {targetAlbum ? (
            <div className="rounded-lg border border-blue-200 bg-blue-50/70 px-4 py-3 text-xs text-slate-700">
              <span className="text-slate-500">โฟลเดอร์ปลายทาง: </span>
              <span className="font-semibold text-[#1E40AF]">{targetAlbum.name}</span>
            </div>
          ) : (
            <div>
              <label
                htmlFor="album-name-input"
                className="block text-sm font-medium text-slate-900"
              >
                ชื่อโฟลเดอร์ (ไม่บังคับ)
              </label>
              <input
                id="album-name-input"
                type="text"
                disabled={isUploading}
                value={albumNameInput}
                onChange={(e) => setAlbumNameInput(e.target.value)}
                placeholder={`เว้นว่างไว้เพื่อใช้ "${defaultAlbumPlaceholder}"`}
                className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1E40AF] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1E40AF] disabled:cursor-not-allowed disabled:bg-slate-50"
              />
            </div>
          )}

          <div>
            <span className="block text-sm font-medium text-slate-900">
              เลือกรูปภาพ (อัปโหลดได้หลายไฟล์)
            </span>
            <p className="mt-0.5 text-xs text-slate-500">
              {isAppsScriptMode
                ? 'รองรับ JPG, PNG, WebP, GIF และ HEIC/HEIF (แปลงเป็น JPG ให้อัตโนมัติ) ขนาดไม่เกิน 25 MB ต่อไฟล์ในโหมด User / Pass'
                : 'รองรับ JPG, PNG, WebP, GIF และ HEIC/HEIF (แปลงเป็น JPG ให้อัตโนมัติ) ขนาดไม่เกิน 50 MB ต่อไฟล์'}
            </p>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,.heic,.heif"
              multiple
              disabled={isUploading}
              onChange={handleFileChange}
              className="sr-only"
              id="album-photo-file-input"
            />

            <button
              type="button"
              disabled={isUploading}
              onClick={() => fileInputRef.current?.click()}
              className="mt-2.5 flex w-full flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/70 px-4 py-6 text-center transition-colors hover:border-[#1E40AF] hover:bg-blue-50/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <ImagePlus className="h-7 w-7 text-[#1E40AF]" aria-hidden="true" />
              <span className="mt-2 text-sm font-medium text-slate-900">
                คลิกเพื่อเลือกไฟล์รูปภาพจากเครื่อง
              </span>
              <span className="mt-1 text-xs text-slate-500">
                เลือกได้ครั้งละหลายรูป หรือกดเลือกเพิ่มเติมได้
              </span>
            </button>
          </div>

          {skippedNotice && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-900"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
              <span>{skippedNotice}</span>
            </div>
          )}

          {errorMessage && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs leading-relaxed text-red-800"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
          )}

          {selectedFiles.length > 0 && (
            <div>
              <div className="mb-2 flex items-center justify-between text-xs text-slate-500">
                <span className="font-medium text-slate-900 tabular-nums">
                  ไฟล์ที่พร้อมอัปโหลด ({selectedFiles.length} ไฟล์)
                </span>
                <button
                  type="button"
                  disabled={isUploading}
                  onClick={() => setSelectedFiles([])}
                  className="font-medium text-red-600 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] disabled:opacity-40"
                >
                  ล้างรายการทั้งหมด
                </button>
              </div>

              <ul className="max-h-48 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 bg-white">
                {selectedFiles.map((file, idx) => (
                  <li
                    key={`${file.name}-${file.size}-${file.lastModified}`}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium text-slate-900">
                        {file.name}
                      </p>
                      <p className="mt-0.5 flex items-center gap-2 text-slate-500">
                        <span className="tabular-nums">
                          {formatFileSize(file.size)}
                        </span>
                        {isHeicFile(file) && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>แปลงเป็น JPG อัตโนมัติ</span>
                          </>
                        )}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={isUploading}
                      onClick={() => removeFileAt(idx)}
                      aria-label={`ลบไฟล์ ${file.name} ออกจากรายการ`}
                      className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {isUploading && progress && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-xl border border-blue-200 bg-blue-50/70 p-4"
            >
              <p className="text-xs font-medium text-slate-900">{phaseText}</p>
              <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-slate-200">
                <div
                  className="h-full bg-[#1E40AF] transition-all duration-200"
                  style={{
                    width: `${
                      progress.phase === 'logging'
                        ? 100
                        : progress.phase === 'uploading'
                        ? progress.filePercent
                        : 12
                    }%`,
                  }}
                />
              </div>
              <p className="mt-2 text-[11px] text-slate-600">
                กรุณาอย่าปิดหน้านี้หรือกดรีเฟรชจนกว่าการอัปโหลดจะเสร็จสมบูรณ์
              </p>
            </div>
          )}
        </div>

        {/* แถบปุ่มด้านล่าง */}
        <div className="flex items-center justify-end gap-3 border-t border-slate-200 bg-slate-50 px-6 py-4">
          <button
            type="button"
            disabled={isUploading}
            onClick={resetAndClose}
            className="min-h-10 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
          >
            ยกเลิก
          </button>
          <button
            type="button"
            disabled={isUploading || selectedFiles.length === 0}
            onClick={handleStartUpload}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#1E40AF] px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#1E3A8A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            {isUploading
              ? 'กำลังบันทึกภาพ...'
              : targetAlbum
              ? 'เพิ่มภาพเข้าโฟลเดอร์นี้'
              : 'สร้างโฟลเดอร์และบันทึกภาพ'}
          </button>
        </div>
      </div>
    </div>
  );
}
