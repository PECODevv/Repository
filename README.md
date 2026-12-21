# คลังภาพองค์กร (Internal Company Photo Album)

เว็บแอปพลิเคชันอัลบั้มรูปภาพภายในองค์กร สร้างด้วย React + Vite เรียกใช้งาน Google Drive API และ Google Sheets API โดยตรงจากเบราว์เซอร์ (ไม่มี Backend)

## ขั้นตอนการตั้งค่า Google Cloud Console

1. **สร้างหรือเลือกโปรเจกต์ใน Google Cloud Console**
   - เปิด [Google Cloud Console](https://console.cloud.google.com/) และเลือกโปรเจกต์ขององค์กร

2. **เปิดใช้งาน API ที่จำเป็น**
   - ไปที่ **APIs & Services → Library**
   - ค้นหาและกด **Enable** ทั้ง 2 รายการ:
     - **Google Drive API**
     - **Google Sheets API**

3. **ตั้งค่า OAuth Consent Screen แบบ Internal**
   - ไปที่ **APIs & Services → OAuth consent screen** (หรือ Google Auth Platform → Branding / Audience)
   - เลือก User Type เป็น **Internal** (จำกัดเฉพาะผู้ใช้ใน Google Workspace ของบริษัทเท่านั้น)
   - กรอกชื่อแอปและอีเมลผู้ติดต่อให้ครบถ้วน และเพิ่ม Scope: `https://www.googleapis.com/auth/drive`

4. **สร้าง OAuth Client ID ชนิด Web application**
   - ไปที่ **APIs & Services → Credentials → Create Credentials → OAuth client ID**
   - เลือก Application type เป็น **Web application**
   - ในหัวข้อ **Authorized JavaScript origins** ให้เพิ่ม URL ที่ใช้รันเว็บแอป เช่น:
     - `http://localhost:3000` (สำหรับพัฒนาในเครื่อง)
     - `https://your-production-domain.com` (สำหรับใช้งานจริง)
   - คัดลอก **Client ID** ที่ได้ไปใส่ในไฟล์ `.env`

5. **เตรียม Google Drive และ Google Sheets**
   - สร้างโฟลเดอร์กลางใน Google Drive (หรือ Shared Drive) แชร์สิทธิ์แก้ไข (Editor / Content manager) ให้สมาชิกองค์กร แล้วคัดลอก Folder ID จาก URL
   - สร้าง Google Sheet สำหรับเก็บ Log แชร์สิทธิ์แก้ไข (Editor) ให้สมาชิกองค์กร (หัวคอลัมน์แนะนำในแถวที่ 1: `เวลา (ISO)`, `ชื่อผู้ใช้`, `อีเมล`, `การกระทำ`, `ชื่ออัลบั้ม`, `ชื่อไฟล์`, `รหัสไฟล์`) แล้วคัดลอก Spreadsheet ID จาก URL

## ตัวอย่างไฟล์ `.env`

สร้างไฟล์ `.env` ที่รากโปรเจกต์ (อ้างอิงจาก `.env.example`):

```env
VITE_GOOGLE_CLIENT_ID="1234567890-xxxxxxxxxxxxxxxx.apps.googleusercontent.com"
VITE_DRIVE_FOLDER_ID="1AbCdEfGhIjKlMnOpQrStUvWxYz"
VITE_LOG_SHEET_ID="1XyZaBcDeFgHiJkLmNoPqRsTuVw"
VITE_COMPANY_DOMAIN="yourcompany.com"
```

## การรันและ build

```bash
npm install
npm run dev
npm run build
```
