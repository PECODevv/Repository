import type { SheetLogEntry } from '../types/album';
import { TokenExpiredError } from '../utils/authError';
import { formatBangkokLogTimestamp } from '../utils/format';
import type { TokenProvider } from './drive';

const DRIVE_FILES_URL = 'https://www.googleapis.com/drive/v3/files';

export async function verifyLogSpreadsheet(
  getToken: TokenProvider,
  sheetId: string
): Promise<{ spreadsheetId: string; title: string }> {
  const token = await getToken();

  let sheetRes: Response;
  try {
    sheetRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        sheetId
      )}?fields=spreadsheetId,properties(title)`,
      {
        headers: { Authorization: `Bearer ${token}` },
      }
    );
  } catch {
    throw new Error(
      'ไม่สามารถเชื่อมต่อ Google Sheets เพื่อตรวจสอบไฟล์ Log ได้ กรุณาตรวจสอบอินเทอร์เน็ต'
    );
  }

  if (sheetRes.status === 401) {
    throw new TokenExpiredError(
      'สิทธิ์การเชื่อมต่อ Google Sheets หมดอายุ กรุณากดปุ่ม "ต่ออายุสิทธิ์ Google Drive" ด้านบน'
    );
  }

  if (!sheetRes.ok) {
    let apiDetail = '';
    try {
      const json = (await sheetRes.json()) as { error?: { message?: string } };
      apiDetail = json.error?.message || '';
    } catch {
      // ignore non-json
    }

    if (sheetRes.status === 400) {
      throw new Error(
        'ลิงก์หรือรหัสที่ระบุไม่ใช่ไฟล์ Google Sheets กรุณาตรวจสอบลิงก์ชีต Log อีกครั้ง'
      );
    }
    if (sheetRes.status === 403) {
      throw new Error(
        `ไม่มีสิทธิ์เข้าถึง Google Sheet นี้ (${apiDetail || 'Forbidden'}) กรุณาเปิดใช้ Google Sheets API และตรวจสอบการแชร์สิทธิ์ชีต`
      );
    }
    if (sheetRes.status === 404) {
      throw new Error(
        'ไม่พบไฟล์ Google Sheet สำหรับ Log กรุณาตรวจสอบลิงก์หรือรหัสอีกครั้ง'
      );
    }
    throw new Error(
      `ไม่สามารถตรวจสอบ Google Sheet ได้ (รหัส ${sheetRes.status}${apiDetail ? `: ${apiDetail}` : ''})`
    );
  }

  const sheetData = (await sheetRes.json()) as {
    spreadsheetId: string;
    properties?: { title?: string };
  };

  // ตรวจสอบสถานะถังขยะและสิทธิ์แก้ไขผ่าน Drive metadata เพื่อป้องกันชีตแบบอ่านอย่างเดียว
  try {
    const driveParams = new URLSearchParams({
      supportsAllDrives: 'true',
      fields: 'id,trashed,capabilities(canEdit)',
    });
    const driveRes = await fetch(
      `${DRIVE_FILES_URL}/${encodeURIComponent(sheetId)}?${driveParams.toString()}`,
      {
        headers: { Authorization: `Bearer ${token}` },
      }
    );
    if (driveRes.ok) {
      const meta = (await driveRes.json()) as {
        trashed?: boolean;
        capabilities?: { canEdit?: boolean };
      };
      if (meta.trashed) {
        throw new Error(
          'ไฟล์ Google Sheet นี้อยู่ในถังขยะ กรุณากู้คืนหรือเลือกชีตอื่น'
        );
      }
      if (meta.capabilities?.canEdit === false) {
        throw new Error(
          'บัญชีของคุณมีสิทธิ์แค่อ่าน Google Sheet นี้ ไม่สามารถบันทึก Log ได้ กรุณาขอสิทธิ์ระดับ Editor (แก้ไข)'
        );
      }
    }
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.includes('ถังขยะ') || err.message.includes('สิทธิ์แค่อ่าน'))
    ) {
      throw err;
    }
    // หาก Drive metadata ตรวจสอบไม่ได้แต่ Sheets API ผ่านแล้ว ให้ใช้งานต่อได้
  }

  return {
    spreadsheetId: sheetData.spreadsheetId,
    title: sheetData.properties?.title || 'Google Sheet Log',
  };
}

export async function createLogSpreadsheet(
  getToken: TokenProvider,
  title = 'Log คลังเก็บไฟล์ภาพและอัลบั้ม'
): Promise<{ spreadsheetId: string; title: string }> {
  const token = await getToken();

  let createRes: Response;
  try {
    createRes = await fetch('https://sheets.googleapis.com/v4/spreadsheets', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json; charset=UTF-8',
      },
      body: JSON.stringify({
        properties: { title },
      }),
    });
  } catch {
    throw new Error(
      'ไม่สามารถเชื่อมต่อ Google Sheets เพื่อสร้างไฟล์ Log ได้ กรุณาตรวจสอบอินเทอร์เน็ต'
    );
  }

  if (createRes.status === 401) {
    throw new TokenExpiredError(
      'สิทธิ์การเชื่อมต่อ Google Sheets หมดอายุ กรุณากดปุ่ม "ต่ออายุสิทธิ์ Google Drive" ด้านบน'
    );
  }

  if (!createRes.ok) {
    throw new Error(
      `ไม่สามารถสร้าง Google Sheet สำหรับ Log ได้ (รหัส ${createRes.status}) กรุณาตรวจสอบสิทธิ์ Google Sheets API`
    );
  }

  const created = (await createRes.json()) as {
    spreadsheetId: string;
    properties?: { title?: string };
  };

  // เพิ่มหัวคอลัมน์ในแถวแรกของชีตใหม่อัตโนมัติ
  try {
    const headerRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        created.spreadsheetId
      )}/values/A:G:append?valueInputOption=RAW`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json; charset=UTF-8',
        },
        body: JSON.stringify({
          majorDimension: 'ROWS',
          values: [
            [
              'เวลา (ไทย)',
              'ชื่อผู้ใช้',
              'อีเมล',
              'การกระทำ',
              'ชื่ออัลบั้ม',
              'ชื่อไฟล์',
              'รหัสไฟล์',
            ],
          ],
        }),
      }
    );

    if (!headerRes.ok) {
      console.warn(
        `สร้างชีต Log สำเร็จ (${created.spreadsheetId}) แต่ไม่สามารถเพิ่มหัวคอลัมน์เริ่มต้นได้ (รหัส ${headerRes.status})`
      );
    }
  } catch (headerErr) {
    console.warn('ไม่สามารถเพิ่มหัวคอลัมน์เริ่มต้นในชีต Log ได้:', headerErr);
  }

  return {
    spreadsheetId: created.spreadsheetId,
    title: created.properties?.title || title,
  };
}

export async function appendLogRows(
  getToken: TokenProvider,
  sheetId: string,
  entries: SheetLogEntry[]
): Promise<void> {
  if (entries.length === 0) return;

  const token = await getToken();
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    sheetId
  )}/values/A:G:append?valueInputOption=RAW`;

  const values = entries.map((entry) => [
    formatBangkokLogTimestamp(entry.timestampIso),
    entry.userName,
    entry.userEmail,
    entry.action,
    entry.albumName,
    entry.fileName,
    entry.fileId,
  ]);

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json; charset=UTF-8',
      },
      body: JSON.stringify({
        majorDimension: 'ROWS',
        values,
      }),
    });
  } catch {
    throw new Error(
      'ไม่สามารถเชื่อมต่อ Google Sheets เพื่อบันทึก Log ได้ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่'
    );
  }

  if (response.status === 401) {
    throw new TokenExpiredError(
      'สิทธิ์การเชื่อมต่อ Google Sheets หมดอายุ กรุณากดปุ่ม "ต่ออายุสิทธิ์ Google Drive" ด้านบน'
    );
  }

  if (!response.ok) {
    let apiDetail = '';
    try {
      const json = (await response.json()) as {
        error?: { message?: string };
      };
      apiDetail = json.error?.message || '';
    } catch {
      // ignore non-json
    }

    if (response.status === 403) {
      throw new Error(
        `ไม่มีสิทธิ์เขียน Log ลง Google Sheets (${apiDetail || 'Forbidden'}) กรุณาเปิดใช้ Google Sheets API ในโปรเจกต์ และแชร์สิทธิ์แก้ไข (Editor) ชีตให้บัญชีของคุณ`
      );
    }
    if (response.status === 404) {
      throw new Error(
        'ไม่พบ Google Sheet สำหรับบันทึก Log กรุณาตรวจสอบรหัส Google Sheet ID ให้ถูกต้อง'
      );
    }
    throw new Error(
      `บันทึก Log ลง Google Sheets ไม่สำเร็จ (รหัส ${response.status}${apiDetail ? `: ${apiDetail}` : ''}) กรุณาตรวจสอบสิทธิ์ของชีต`
    );
  }
}
