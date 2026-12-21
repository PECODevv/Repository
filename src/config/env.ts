export interface AppEnvConfig {
  driveFolderId: string;
  logSheetId: string;
  companyDomain: string;
  appsScriptUrl: string;
}

const cleanEnv = (value: unknown): string =>
  typeof value === 'string' ? value.trim() : '';

export function readAppEnv(): AppEnvConfig {
  const driveFolderId = cleanEnv(import.meta.env.VITE_DRIVE_FOLDER_ID);
  const logSheetId = cleanEnv(import.meta.env.VITE_LOG_SHEET_ID);
  const rawDomain = cleanEnv(import.meta.env.VITE_COMPANY_DOMAIN);
  const companyDomain = rawDomain.replace(/^@+/, '').toLowerCase();
  const appsScriptUrl = cleanEnv(import.meta.env.VITE_APPS_SCRIPT_URL);

  return {
    driveFolderId,
    logSheetId,
    companyDomain,
    appsScriptUrl,
  };
}

/** แปลงลิงก์ Google Drive หรือ Google Sheets ให้เหลือเฉพาะรหัส ID */
export function extractGoogleResourceId(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '';

  const folderMatch = trimmed.match(/\/folders\/([a-zA-Z0-9_-]+)/);
  if (folderMatch?.[1]) return folderMatch[1];

  const sheetMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
  if (sheetMatch?.[1]) return sheetMatch[1];

  const idParamMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (idParamMatch?.[1]) return idParamMatch[1];

  return trimmed;
}
