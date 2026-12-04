import { Download, Upload } from 'lucide-react';
import { useRef } from 'react';
import { backupFileName, createBackup, daysSinceBackup, parseBackup } from '../backup';
import { ValidationError } from '../errors';
import type { AppData } from '../types';
import { shareOrDownload } from '../share';
import { useDialogs } from './Dialogs';
import InfoTip from './InfoTip';

interface Props {
  data: AppData;
  onChange: (data: AppData) => void;
  /** Signed in: the data also lives in the cloud. */
  synced?: boolean;
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
}

export default function BackupCard({ data, onChange, synced = false }: Props) {
  const { confirm, toast } = useDialogs();
  const fileInput = useRef<HTMLInputElement>(null);
  const since = daysSinceBackup(data);

  async function exportBackup() {
    const now = new Date();
    const name = backupFileName(now);
    const blob = new Blob([createBackup(data, now)], { type: 'application/json' });
    try {
      if (!(await shareOrDownload(blob, name, 'Sao lưu chi tiêu'))) return;
    } catch {
      toast('Không xuất được file sao lưu');
      return;
    }
    onChange({ ...data, settings: { ...data.settings, lastBackupAt: now.toISOString() } });
    toast('Đã xuất file sao lưu');
  }

  async function importBackup(file: File) {
    let parsed;
    try {
      parsed = parseBackup(await file.text());
    } catch (error) {
      toast(error instanceof ValidationError ? error.message : 'Không đọc được file');
      return;
    }
    const when = parsed.exportedAt ? ` ngày ${formatDate(parsed.exportedAt)}` : '';
    const ok = await confirm({
      title: 'Thay toàn bộ dữ liệu hiện tại?',
      message:
        `Bản sao lưu${when}: ${parsed.data.transactions.length} giao dịch, ` +
        `${parsed.data.sources.length} tài khoản. Dữ liệu đang có (${data.transactions.length} giao dịch) sẽ bị thay thế.`,
      confirmLabel: 'Khôi phục',
      destructive: true,
    });
    if (!ok) return;
    const previous = data;
    onChange(parsed.data);
    toast({ text: 'Đã khôi phục dữ liệu', actionLabel: 'Hoàn tác', onAction: () => onChange(previous) });
  }

  return (
    <section>
      <div className="card form">
        {synced ? (
          <p className="muted">
            Dữ liệu đã đồng bộ lên mây nên mất máy hay cài lại vẫn còn. File sao lưu để phòng lỡ tay xoá nhầm
            (xoá trên máy là trên mây cũng xoá theo): thỉnh thoảng xuất một file là đủ.
            {since !== null &&
              ` Lần xuất gần nhất: ${formatDate(data.settings.lastBackupAt!)}${since > 0 ? ` (${since} ngày trước)` : ' (hôm nay)'}.`}
            <InfoTip>Khôi phục từ file khi đang đăng nhập sẽ thay luôn dữ liệu trên mây.</InfoTip>
          </p>
        ) : (
          <p className={since === null || since > 30 ? 'text-danger' : 'muted'}>
            {since === null
              ? 'Chưa sao lưu lần nào.'
              : `Lần sao lưu gần nhất: ${formatDate(data.settings.lastBackupAt!)}${since > 0 ? ` (${since} ngày trước)` : ' (hôm nay)'}.`}
            <InfoTip>
              Dữ liệu chỉ nằm trên máy này. Xoá app khỏi màn hình chính hoặc xoá dữ liệu trình duyệt là
              mất hết, nên hãy sao lưu định kỳ vào iCloud Drive / Google Drive, hoặc đăng nhập để tự lưu lên
              mây (Cài đặt → Tài khoản & đồng bộ).
            </InfoTip>
          </p>
        )}
        <div className="row-actions">
          <button type="button" className="primary" onClick={exportBackup}>
            <Download size={16} aria-hidden="true" /> Xuất file sao lưu
          </button>
          <button type="button" onClick={() => fileInput.current?.click()}>
            <Upload size={16} aria-hidden="true" /> Khôi phục
          </button>
        </div>
        <input
          ref={fileInput}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void importBackup(file);
          }}
        />
      </div>
    </section>
  );
}
