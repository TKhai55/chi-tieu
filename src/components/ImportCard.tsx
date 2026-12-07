import { ClipboardPaste, FileSpreadsheet } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import {
  applyImport,
  FIELD_LABELS,
  guessDateOrder,
  guessMapping,
  looksLikeHeader,
  MAX_IMPORT_ROWS,
  parseDateCell,
  planImport,
  type DateOrder,
  type Field,
  type Mapping,
} from '../importer';
import { parseDelimited, readXlsx, type Cell } from '../sheet';
import { activeSources } from '../sources';
import type { AppData } from '../types';
import { useDialogs } from './Dialogs';
import InfoTip from './InfoTip';

interface Props {
  data: AppData;
  onChange: (data: AppData) => void;
}

/** Always offered; the rest only when the file has them (the app's own export does). */
const MAIN_FIELDS: Field[] = ['date', 'amount', 'expense', 'income', 'type', 'category', 'subcategory', 'source', 'toSource', 'note'];
const EXTRA_FIELDS: Field[] = ['event', 'currency', 'foreignAmount', 'rate'];

const letter = (i: number) => (i < 26 ? String.fromCharCode(65 + i) : `${String.fromCharCode(64 + Math.floor(i / 26))}${String.fromCharCode(65 + (i % 26))}`);
const dmy = (iso?: string) => (iso ? `${iso.slice(8)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '');

/** CSV from Excel on Windows is often not UTF-8. */
async function readText(file: File): Promise<string> {
  const bytes = await file.arrayBuffer();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1258').decode(bytes);
  }
}

/** Brings in transactions from another app or an old spreadsheet. */
export default function ImportCard({ data, onChange }: Props) {
  const { toast } = useDialogs();
  const fileInput = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<Cell[][] | null>(null);
  const [fileName, setFileName] = useState('');
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasted, setPasted] = useState('');
  const [mapping, setMapping] = useState<Mapping>({});
  const [hasHeader, setHasHeader] = useState(true);
  const [dateOrder, setDateOrder] = useState<DateOrder>('dmy');
  const sources = activeSources(data).filter((s) => s.kind !== 'person');
  const [defaultSourceId, setDefaultSourceId] = useState(sources[0]?.id ?? '');
  const [keepBalances, setKeepBalances] = useState(true);

  function load(next: Cell[][], name: string) {
    if (next.length === 0) {
      toast('Không thấy dòng dữ liệu nào');
      return;
    }
    const guessed = guessMapping(next[0]);
    const header = looksLikeHeader(guessed);
    setRows(next);
    setFileName(name);
    setMapping(header ? guessed : {});
    setHasHeader(header);
    setDateOrder(guessDateOrder(next.map((r) => r[guessed.date ?? 0] ?? '')));
  }

  async function readFile(file: File) {
    try {
      if (/\.xls$/i.test(file.name)) {
        toast('File .xls cũ: mở bằng Excel rồi lưu thành .xlsx hoặc CSV');
        return;
      }
      const isXlsx = /\.xlsx$/i.test(file.name) || file.type.includes('spreadsheetml');
      load(isXlsx ? await readXlsx(await file.arrayBuffer()) : parseDelimited(await readText(file)), file.name);
    } catch {
      toast('Không đọc được file này');
    }
  }

  const columns = rows ? Math.max(...rows.slice(0, 50).map((r) => r.length)) : 0;
  const sample = rows?.[hasHeader ? 1 : 0] ?? [];
  const columnLabel = (i: number) => {
    const name = hasHeader ? String(rows?.[0]?.[i] ?? '').trim() : '';
    const cell = sample[i] ?? '';
    // Excel keeps dates as day numbers: show them as dates.
    const example = (i === mapping.date && typeof cell === 'number' ? dmy(parseDateCell(cell) ?? '') : String(cell).trim()).slice(0, 18);
    return `${letter(i)}${name ? ` · ${name}` : ''}${example ? ` (${example})` : ''}`;
  };
  const ready = mapping.date !== undefined && (mapping.amount !== undefined || mapping.expense !== undefined || mapping.income !== undefined);
  const plan = useMemo(
    () => (rows && ready && defaultSourceId ? planImport(data, rows, { mapping, hasHeader, dateOrder, defaultSourceId }) : null),
    [data, rows, ready, mapping, hasHeader, dateOrder, defaultSourceId],
  );
  const fields = [...MAIN_FIELDS, ...EXTRA_FIELDS.filter((f) => mapping[f] !== undefined)];

  function setField(field: Field, value: string) {
    const next = { ...mapping };
    if (value === '') delete next[field];
    else next[field] = Number(value);
    setMapping(next);
  }

  function runImport() {
    if (!plan || plan.inputs.length === 0) return;
    const previous = data;
    try {
      onChange(applyImport(data, plan, keepBalances));
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Không nhập được');
      return;
    }
    toast({ text: `Đã nhập ${plan.inputs.length} giao dịch`, actionLabel: 'Hoàn tác', onAction: () => onChange(previous) });
    setRows(null);
    setPasted('');
    setPasteOpen(false);
  }

  return (
    <section>
      <h2>Nhập từ Excel / CSV</h2>
      <div className="card form">
        {!rows ? (
          <>
            <p className="muted">
              Chuyển dữ liệu từ sổ Excel, Google Sheets hay app khác: chọn file .xlsx / .csv, hoặc chép các ô rồi dán vào.
              App tự nhận cột ngày, số tiền, danh mục…; bạn xem trước rồi mới nhập.
              <InfoTip>
                Cần ít nhất cột ngày và cột số tiền. Số âm (hoặc cột Chi riêng) là khoản chi, số dương là khoản thu; không
                có số âm thì tất cả là khoản chi. Dòng đã có trong app được bỏ qua, nên nhập lại cùng file không bị trùng.
              </InfoTip>
            </p>
            <div className="row-actions">
              <button type="button" className="primary" onClick={() => fileInput.current?.click()}>
                <FileSpreadsheet size={16} aria-hidden="true" /> Chọn file
              </button>
              <button type="button" onClick={() => setPasteOpen(!pasteOpen)} aria-expanded={pasteOpen}>
                <ClipboardPaste size={16} aria-hidden="true" /> Dán từ bảng tính
              </button>
            </div>
            {pasteOpen && (
              <>
                <textarea
                  className="paste-area"
                  rows={5}
                  value={pasted}
                  onChange={(e) => setPasted(e.target.value)}
                  placeholder={'Chép các ô (cả dòng tiêu đề) trong Excel / Google Sheets / Numbers rồi dán vào đây'}
                />
                <button type="button" disabled={!pasted.trim()} onClick={() => load(parseDelimited(pasted), 'dữ liệu dán')}>
                  Đọc dữ liệu
                </button>
              </>
            )}
            <input
              ref={fileInput}
              type="file"
              accept=".csv,.tsv,.txt,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void readFile(file);
              }}
            />
          </>
        ) : (
          <>
            <p className="muted">
              {fileName}: {rows.length - (hasHeader ? 1 : 0)} dòng.{' '}
              <button type="button" className="link-button" onClick={() => setRows(null)}>
                Chọn file khác
              </button>
            </p>
            <label className="checkbox small">
              <input type="checkbox" checked={hasHeader} onChange={(e) => setHasHeader(e.target.checked)} />
              Dòng đầu là tiêu đề cột
            </label>
            <div className="import-map">
              {fields.map((f) => (
                <label key={f}>
                  {FIELD_LABELS[f]}
                  <select value={mapping[f] ?? ''} onChange={(e) => setField(f, e.target.value)}>
                    <option value="">— Không có —</option>
                    {Array.from({ length: columns }, (_, i) => (
                      <option key={i} value={i}>
                        {columnLabel(i)}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
              <label>
                Kiểu ngày
                <select value={dateOrder} onChange={(e) => setDateOrder(e.target.value as DateOrder)}>
                  <option value="dmy">Ngày/tháng/năm</option>
                  <option value="mdy">Tháng/ngày/năm</option>
                </select>
              </label>
              <label>
                Tài khoản khi trống / không khớp
                <select value={defaultSourceId} onChange={(e) => setDefaultSourceId(e.target.value)}>
                  {sources.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="checkbox small">
              <input type="checkbox" checked={keepBalances} onChange={(e) => setKeepBalances(e.target.checked)} />
              Giữ nguyên số dư hiện tại
              <InfoTip>
                Bật khi nhập lịch sử cũ: số dư các tài khoản hôm nay không đổi (app chỉnh số dư ban đầu cho khớp). Tắt khi
                nhập các giao dịch mới chưa ghi, để số dư trừ / cộng theo.
              </InfoTip>
            </label>

            {!ready ? (
              <p className="message error">Chọn cột Ngày và cột Số tiền (hoặc cột tiền chi / thu).</p>
            ) : (
              plan && (
                <div className="import-preview">
                  <p>
                    <strong>Sẽ nhập {plan.inputs.length} giao dịch</strong>
                    {plan.inputs.length > 0 &&
                      ` (${[
                        plan.counts.expense && `${plan.counts.expense} chi`,
                        plan.counts.income && `${plan.counts.income} thu`,
                        plan.counts.transfer && `${plan.counts.transfer} chuyển`,
                      ]
                        .filter(Boolean)
                        .join(', ')}), từ ${dmy(plan.from)} đến ${dmy(plan.to)}`}
                    .
                  </p>
                  <ul className="muted">
                    {plan.duplicates > 0 && <li>Bỏ qua {plan.duplicates} dòng đã có trong app.</li>}
                    {plan.overLimit > 0 && (
                      <li>
                        Còn {plan.overLimit} dòng quá giới hạn {MAX_IMPORT_ROWS.toLocaleString('vi-VN')} dòng mỗi lần (để
                        không vượt hạn mức miễn phí): ngày mai nhập lại cùng file, app tự bỏ phần đã nhập.
                      </li>
                    )}
                    {plan.newSubcategories.length > 0 && (
                      <li>
                        Danh mục mới (tạo thành danh mục con): {plan.newSubcategories.map((s) => s.label).join(', ')}.
                      </li>
                    )}
                    {plan.unknownSources.length > 0 && (
                      <li>
                        Không có tài khoản {plan.unknownSources.join(', ')}: ghi vào{' '}
                        {sources.find((s) => s.id === defaultSourceId)?.name}. Muốn tách riêng thì tạo tài khoản cùng tên ở
                        tab Tài khoản trước.
                      </li>
                    )}
                    {plan.skipped.length > 0 && (
                      <li>
                        Không đọc được {plan.skipped.length} dòng:{' '}
                        {plan.skipped
                          .slice(0, 5)
                          .map((s) => `dòng ${s.row} (${s.reason.toLowerCase()})`)
                          .join(', ')}
                        {plan.skipped.length > 5 ? '…' : ''}
                      </li>
                    )}
                  </ul>
                  <button type="button" className="primary block" disabled={plan.inputs.length === 0} onClick={runImport}>
                    Nhập {plan.inputs.length} giao dịch
                  </button>
                </div>
              )
            )}
          </>
        )}
      </div>
    </section>
  );
}
