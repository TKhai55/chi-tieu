import { Pencil, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { amountFromExpression } from '../amount';
import { parentCategoryId } from '../categories';
import { ValidationError } from '../errors';
import { formatVND } from '../format';
import { categoryIcon, IconBadge, subcategoryIcon, TRANSFER_ICON } from '../icons';
import { removeTemplate, updateTemplate } from '../templates';
import type { AppData, QuickTemplate } from '../types';
import AmountInput from './AmountInput';
import { useDialogs } from './Dialogs';
import InfoTip from './InfoTip';

interface Props {
  data: AppData;
  onChange: (data: AppData) => void;
}

function EditRow({
  template,
  onSave,
  onCancel,
}: {
  template: QuickTemplate;
  onSave: (label: string, amount: number) => boolean;
  onCancel: () => void;
}) {
  const [label, setLabel] = useState(template.label);
  const [amountText, setAmountText] = useState(template.amount ? String(template.amount) : '');
  const amount = /^0*$/.test(amountText) ? 0 : amountFromExpression(amountText);
  return (
    <form
      className="form inset"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(label, amount ?? Number.NaN);
      }}
    >
      <input aria-label="Tên mẫu" value={label} onChange={(e) => setLabel(e.target.value)} />
      <AmountInput label="Số tiền (để trống = hỏi mỗi lần)" value={amountText} onChange={setAmountText} allowZero />
      <div className="row-actions">
        <button type="submit" className="primary">
          Lưu
        </button>
        <button type="button" onClick={onCancel}>
          Huỷ
        </button>
      </div>
    </form>
  );
}

export default function TemplatesSettings({ data, onChange }: Props) {
  const { confirm, toast } = useDialogs();
  const [editingId, setEditingId] = useState<string | null>(null);
  const origin = typeof window === 'undefined' ? '' : window.location.origin;

  async function remove(t: QuickTemplate) {
    if (!(await confirm({ title: `Xoá mẫu "${t.label}"?`, confirmLabel: 'Xoá mẫu', destructive: true }))) return;
    onChange(removeTemplate(data, t.id));
    toast(`Đã xoá mẫu "${t.label}"`);
  }

  const icon = (t: QuickTemplate) => {
    if (t.type === 'transfer') return TRANSFER_ICON;
    const parent = parentCategoryId(data, t.categoryId);
    return parent === t.categoryId ? categoryIcon(parent) : subcategoryIcon(t.categoryId, parent);
  };

  return (
    <>
      <div className="card form">
        <p className="muted">
          Tạo mẫu bằng cách tick "Lưu làm mẫu nhanh" khi thêm giao dịch, hoặc bấm gợi ý có dấu + dưới nút
          "Thêm giao dịch".
          <InfoTip>
            Mẫu có số tiền: bấm là ghi ngay cho hôm nay (có Hoàn tác). Mẫu không có số tiền: bấm là mở
            form điền sẵn, chỉ cần gõ số.
          </InfoTip>
        </p>
      </div>

      {data.templates.length > 0 && (
        <ul className="list" style={{ marginTop: 16 }}>
          {data.templates.map((t) =>
            editingId === t.id ? (
              <li key={t.id}>
                <EditRow
                  template={t}
                  onCancel={() => setEditingId(null)}
                  onSave={(label, amount) => {
                    try {
                      onChange(updateTemplate(data, t.id, { label, amount }));
                      setEditingId(null);
                      return true;
                    } catch (e) {
                      if (e instanceof ValidationError) toast(e.message);
                      else throw e;
                      return false;
                    }
                  }}
                />
              </li>
            ) : (
              <li key={t.id} className="list-row">
                <IconBadge style={icon(t)} size={32} />
                <div className="row-main">
                  <div>{t.label}</div>
                  <div className="muted wrap">
                    {t.amount > 0 ? formatVND(t.amount) : 'Hỏi số tiền mỗi lần'}
                    {data.sources.find((s) => s.id === t.sourceId) &&
                      ` · ${data.sources.find((s) => s.id === t.sourceId)!.name}`}
                  </div>
                </div>
                <div className="row-actions">
                  <button type="button" className="icon-button" aria-label={`Sửa ${t.label}`} onClick={() => setEditingId(t.id)}>
                    <Pencil size={16} />
                  </button>
                  <button type="button" className="icon-button danger" aria-label={`Xoá ${t.label}`} onClick={() => remove(t)}>
                    <Trash2 size={16} />
                  </button>
                </div>
              </li>
            ),
          )}
        </ul>
      )}

      <h3>
        Link nhập nhanh (Android, máy tính)
        <InfoTip>
          Mở link là app mở form điền sẵn; thêm &save=1 để ghi luôn. Trên Android có thể tạo lối tắt
          màn hình chính hoặc dùng app tự động hoá. Trên iPhone, Phím tắt chỉ mở được Safari (dữ liệu
          riêng với app ở màn hình chính), nên hãy dùng Mẫu nhanh trong app.
        </InfoTip>
      </h3>
      <div className="card">
        <code className="link-example">{origin}/?add=chi&amp;amount=45000&amp;cat=ca phe&amp;src=MoMo</code>
        {data.templates[0] && (
          <code className="link-example">
            {origin}/?template={encodeURIComponent(data.templates[0].label)}&amp;save=1
          </code>
        )}
      </div>
    </>
  );
}
