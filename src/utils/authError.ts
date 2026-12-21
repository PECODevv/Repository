export class TokenExpiredError extends Error {
  constructor(
    message = 'สิทธิ์การเชื่อมต่อ Google Drive หมดอายุ กรุณากดปุ่ม "ต่ออายุสิทธิ์ Google Drive" เพื่อใช้งานต่อ'
  ) {
    super(message);
    this.name = 'TokenExpiredError';
  }
}

export function isTokenExpiredError(err: unknown): boolean {
  return err instanceof TokenExpiredError || (err instanceof Error && err.name === 'TokenExpiredError');
}
