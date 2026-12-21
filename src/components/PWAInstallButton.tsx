import { useState } from 'react';
import { Download, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'sidebar' | 'inline';
}

export function PWAInstallButton({
  variant = 'inline',
}: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const buttonClasses =
    variant === 'sidebar'
      ? 'inline-flex min-h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-1.5 text-xs font-medium text-[#1E40AF] transition-colors hover:bg-blue-100/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] whitespace-nowrap'
      : 'inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 transition-colors hover:border-[#1E40AF]/40 hover:bg-blue-50/50 hover:text-[#1E40AF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] whitespace-nowrap shrink-0';

  if (isInstallable) {
    return (
      <button type="button" onClick={install} className={buttonClasses}>
        <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        ติดตั้งเป็นแอปบนเครื่อง
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={buttonClasses}
        >
          <Smartphone className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          เพิ่มลงหน้าจอมือถือ
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-install-title"
            onClick={() => setShowIOSGuide(false)}
          >
            <div
              className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 text-slate-900 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3
                    id="ios-install-title"
                    className="font-display text-lg font-semibold text-slate-900"
                  >
                    ติดตั้งลง iPhone / iPad
                  </h3>
                  <p className="mt-1 text-xs text-slate-500">
                    เปิดใช้งานเต็มจอได้ทันทีจากหน้าจอโฮม
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="ปิดคำแนะนำ"
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <ol className="mt-4 space-y-2.5 text-sm leading-relaxed text-slate-700">
                <li className="flex items-start gap-2">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-blue-50 text-xs font-semibold text-[#1E40AF]">
                    1
                  </span>
                  <span>
                    กดปุ่ม{' '}
                    <strong className="inline-flex items-center gap-1 font-semibold text-slate-900">
                      <Share className="inline h-3.5 w-3.5" aria-hidden="true" />
                      แชร์ (Share)
                    </strong>{' '}
                    บนแถบเครื่องมือ Safari
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-blue-50 text-xs font-semibold text-[#1E40AF]">
                    2
                  </span>
                  <span>
                    เลื่อนลงแล้วเลือก{' '}
                    <strong className="font-semibold text-slate-900">
                      เพิ่มไปยังหน้าจอโฮม (Add to Home Screen)
                    </strong>
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-blue-50 text-xs font-semibold text-[#1E40AF]">
                    3
                  </span>
                  <span>
                    กด <strong className="font-semibold text-slate-900">เพิ่ม (Add)</strong> เพื่อสร้างไอคอนแอป
                  </span>
                </li>
              </ol>

              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 min-h-10 w-full rounded-lg bg-[#1E40AF] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#1E3A8A]"
              >
                เข้าใจแล้ว
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}
