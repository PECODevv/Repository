import { useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowRight,
  ExternalLink,
  FolderPlus,
  Settings2,
} from 'lucide-react';
import { extractGoogleResourceId } from '../config/env';
import {
  createRootWorkspaceFolder,
  verifyDriveFolder,
  type TokenProvider,
} from '../services/drive';
import {
  createLogSpreadsheet,
  verifyLogSpreadsheet,
} from '../services/sheets';
import { asUpdateWorkspaceConfig } from '../services/appsScriptClient';
import {
  saveCentralWorkspaceConfig,
  type CentralWorkspaceConfig,
} from '../services/workspaceConfig';

interface WorkspaceSetupProps {
  initialFolderId: string;
  initialSheetId: string;
  initialCompanyDomain: string;
  ensureInteractiveToken: (minValidMs?: number) => Promise<string>;
  isAppsScriptMode?: boolean;
  onSaveConfig: (saved: CentralWorkspaceConfig) => void;
  onCancel?: () => void;
}

export function WorkspaceSetup({
  initialFolderId,
  initialSheetId,
  initialCompanyDomain,
  ensureInteractiveToken,
  isAppsScriptMode = false,
  onSaveConfig,
  onCancel,
}: WorkspaceSetupProps) {
  const [folderInput, setFolderInput] = useState(initialFolderId);
  const [sheetInput, setSheetInput] = useState(initialSheetId);
  const [domainInput, setDomainInput] = useState(
    initialCompanyDomain || 'practicum.co.th'
  );
  const [isProcessing, setIsProcessing] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const persistAndComplete = async (folderId: string, sheetId: string) => {
    const saved = await saveCentralWorkspaceConfig({
      driveFolderId: folderId,
      logSheetId: sheetId,
      companyDomain: domainInput,
    });
    onSaveConfig(saved);
  };

  const handleAutoCreate = async () => {
    setIsProcessing(true);
    setErrorMessage(null);
    setStatusNote('กำลังตรวจสอบสิทธิ์และสร้างโฟลเดอร์กลาง...');
    try {
      const token = await ensureInteractiveToken();
      const staticTokenProvider: TokenProvider = async () => token;
      const folder = await createRootWorkspaceFolder(staticTokenProvider);
      setFolderInput(folder.id);

      setStatusNote('กำลังสร้างไฟล์ Google Sheet สำหรับบันทึก Log...');
      const sheet = await createLogSpreadsheet(staticTokenProvider);
      setSheetInput(sheet.spreadsheetId);

      setStatusNote('กำลังบันทึกค่ากลางลงระบบ...');
      await persistAndComplete(folder.id, sheet.spreadsheetId);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'ไม่สามารถสร้างโฟลเดอร์และไฟล์ชีตอัตโนมัติได้ กรุณาลองใหม่อีกครั้ง'
      );
    } finally {
      setStatusNote(null);
      setIsProcessing(false);
    }
  };

  const handleManualSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const cleanedFolderId = extractGoogleResourceId(folderInput);
    const cleanedSheetId = extractGoogleResourceId(sheetInput);

    if (!cleanedFolderId || !cleanedSheetId) {
      setErrorMessage(
        'กรุณาระบุทั้งรหัสโฟลเดอร์ Google Drive และรหัส Google Sheet (สามารถวางเป็นลิงก์เต็มได้)'
      );
      return;
    }

    setIsProcessing(true);
    setErrorMessage(null);
    setStatusNote('กำลังตรวจสอบโฟลเดอร์ Google Drive และ Google Sheet...');
    try {
      if (isAppsScriptMode) {
        const saved = await asUpdateWorkspaceConfig({
          driveFolderId: cleanedFolderId,
          logSheetId: cleanedSheetId,
        });
        onSaveConfig({
          driveFolderId: saved.driveFolderId,
          logSheetId: saved.logSheetId,
          companyDomain: '',
          configuredByName: 'ผู้ดูแลระบบ',
        });
        return;
      }

      const token = await ensureInteractiveToken();
      const staticTokenProvider: TokenProvider = async () => token;

      await Promise.all([
        verifyDriveFolder(staticTokenProvider, cleanedFolderId),
        verifyLogSpreadsheet(staticTokenProvider, cleanedSheetId),
      ]);

      setStatusNote('ตรวจสอบปลายทางสำเร็จ กำลังบันทึกค่ากลาง...');
      await persistAndComplete(cleanedFolderId, cleanedSheetId);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'ไม่สามารถบันทึกการตั้งค่าลงฐานข้อมูลกลางได้ กรุณาลองใหม่อีกครั้ง'
      );
    } finally {
      setStatusNote(null);
      setIsProcessing(false);
    }
  };

  return (
    <section
      aria-labelledby="workspace-setup-heading"
      className="mx-auto max-w-2xl rounded-xl border border-slate-200 bg-white p-6 text-slate-900 sm:p-8"
    >
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-[#1E40AF]">
          <Settings2 className="h-5 w-5" aria-hidden="true" />
        </div>
        <div>
          <h1
            id="workspace-setup-heading"
            className="font-display text-xl font-bold text-slate-900 sm:text-2xl"
          >
            ตั้งค่าโฟลเดอร์กลางและชีต Log (ครั้งเดียวสำหรับทั้งบริษัท)
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
            ค่าที่บันทึกในหน้านี้จะถูกจำไว้ในระบบกลาง พนักงานทุกคนที่ล็อกอินเข้ามาภายหลังจะมองเห็นโฟลเดอร์และอัปโหลดภาพได้ทันทีโดยไม่ต้องกรอกลิงก์อีก
          </p>
        </div>
      </div>

      {statusNote && (
        <div
          role="status"
          aria-live="polite"
          className="mt-5 rounded-lg border border-blue-200 bg-blue-50/70 px-4 py-3 text-xs font-medium text-[#1E40AF]"
        >
          {statusNote}
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="mt-5 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs leading-relaxed text-red-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      )}

      {!isAppsScriptMode && (
        <>
          {/* ตั้งค่าโดเมนอีเมลบริษัทที่อนุญาต */}
          <div className="mt-6">
            <label
              htmlFor="company-domain-input"
              className="block text-xs font-medium text-slate-900"
            >
              โดเมนอีเมลบริษัทที่อนุญาตให้เข้าใช้งาน (เว้นว่างได้หากไม่จำกัด)
            </label>
            <input
              id="company-domain-input"
              type="text"
              disabled={isProcessing}
              value={domainInput}
              onChange={(e) => setDomainInput(e.target.value)}
              placeholder="เช่น practicum.co.th"
              className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1E40AF] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1E40AF] disabled:opacity-50"
            />
          </div>

          {/* ตัวเลือกที่ 1: สร้างให้อัตโนมัติใน 1 คลิก */}
          <div className="mt-5 rounded-xl border border-blue-200/80 bg-blue-50/40 p-5">
            <h2 className="text-sm font-semibold text-slate-900">
              วิธีที่เร็วที่สุด: ให้ระบบสร้างให้ใหม่ใน Google Drive ของคุณ
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">
              สร้างโฟลเดอร์ชื่อ &ldquo;คลังเก็บไฟล์ภาพและอัลบั้ม (บริษัท)&rdquo; และไฟล์ Google Sheet พร้อมบันทึกเป็นค่ากลางของบริษัททันที
            </p>
            <button
              type="button"
              disabled={isProcessing}
              onClick={handleAutoCreate}
              className="mt-4 inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#1E40AF] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#1E3A8A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
            >
              <FolderPlus className="h-4 w-4" aria-hidden="true" />
              {isProcessing
                ? 'กำลังดำเนินการ...'
                : 'สร้างโฟลเดอร์และชีต Log อัตโนมัติ'}
            </button>
          </div>
        </>
      )}

      {/* ตัวเลือกที่ 2: วางลิงก์หรือรหัสที่มีอยู่แล้ว */}
      <form onSubmit={handleManualSubmit} className="mt-6 space-y-4">
        <div className={isAppsScriptMode ? '' : 'border-t border-slate-200 pt-5'}>
          <h2 className="text-sm font-semibold text-slate-900">
            {isAppsScriptMode
              ? 'ระบุโฟลเดอร์ Google Drive และชีต Log ของบริษัท'
              : 'หรือระบุโฟลเดอร์และชีตที่มีอยู่แล้ว'}
          </h2>
        </div>

        <div>
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="drive-folder-input"
              className="block text-xs font-medium text-slate-900"
            >
              ลิงก์หรือรหัสโฟลเดอร์ Google Drive (Folder ID)
            </label>
            {extractGoogleResourceId(folderInput) && (
              <a
                href={`https://drive.google.com/drive/folders/${encodeURIComponent(
                  extractGoogleResourceId(folderInput)
                )}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1E40AF] hover:underline"
              >
                เปิดโฟลเดอร์ใน Drive
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            )}
          </div>
          <input
            id="drive-folder-input"
            type="text"
            disabled={isProcessing}
            value={folderInput}
            onChange={(e) => setFolderInput(e.target.value)}
            placeholder="เช่น https://drive.google.com/drive/folders/1AbCdEf... หรือ 1AbCdEf..."
            className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1E40AF] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1E40AF] disabled:opacity-50"
          />
        </div>

        <div>
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="log-sheet-input"
              className="block text-xs font-medium text-slate-900"
            >
              ลิงก์หรือรหัส Google Sheet สำหรับ Log (Spreadsheet ID)
            </label>
            {extractGoogleResourceId(sheetInput) && (
              <a
                href={`https://docs.google.com/spreadsheets/d/${encodeURIComponent(
                  extractGoogleResourceId(sheetInput)
                )}/edit`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1E40AF] hover:underline"
              >
                เปิดชีต Log
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            )}
          </div>
          <input
            id="log-sheet-input"
            type="text"
            disabled={isProcessing}
            value={sheetInput}
            onChange={(e) => setSheetInput(e.target.value)}
            placeholder="เช่น https://docs.google.com/spreadsheets/d/1XyZaBc.../edit หรือ 1XyZaBc..."
            className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1E40AF] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1E40AF] disabled:opacity-50"
          />
        </div>

        <p className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs leading-relaxed text-slate-600">
          คำแนะนำสำหรับการใช้งานหลายคน: กรุณาแชร์สิทธิ์แก้ไข (Editor) ของทั้งโฟลเดอร์ Google Drive และ Google Sheet นี้ให้พนักงานในบริษัท (หรือใช้ Shared Drive) เพื่อให้ทุกคนเห็นและบันทึกภาพร่วมกันได้
        </p>

        <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
          {onCancel && (
            <button
              type="button"
              disabled={isProcessing}
              onClick={onCancel}
              className="min-h-10 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] disabled:opacity-50 whitespace-nowrap"
            >
              ยกเลิก
            </button>
          )}
          <button
            type="submit"
            disabled={isProcessing}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-[#1E40AF] bg-white px-4 py-2 text-sm font-semibold text-[#1E40AF] transition-colors hover:bg-[#1E40AF] hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] disabled:opacity-50 whitespace-nowrap"
          >
            <span>
              {isProcessing ? 'กำลังบันทึกค่ากลาง...' : 'บันทึกและใช้งานโฟลเดอร์นี้'}
            </span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </form>
    </section>
  );
}
