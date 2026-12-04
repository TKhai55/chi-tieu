import { Delete } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { amountFromExpression, pressKey } from '../amount';
import { formatVND } from '../format';

interface Props {
  label: string;
  /** Keypad expression, e.g. "45000+30000". */
  value: string;
  onChange: (value: string) => void;
  /** Open the keypad right away (adding a new transaction). */
  autoOpen?: boolean;
  /** Empty or 0 is a valid value (opening balances). */
  allowZero?: boolean;
  /** The row already names it; the label still shows above the keypad. */
  hideLabel?: boolean;
}

const KEYS = [
  ['7', '8', '9', '÷'],
  ['4', '5', '6', '×'],
  ['1', '2', '3', '−'],
  ['000', '0', '⌫', '+'],
] as const;

const KEYBOARD_MAP: Record<string, string> = {
  '+': '+',
  '-': '−',
  '*': '×',
  x: '×',
  '/': '÷',
  Backspace: '⌫',
  Delete: 'C',
  '=': '=',
};

const groupFormatter = new Intl.NumberFormat('vi-VN');

/** "45000+30000" -> "45.000 + 30.000" */
function formatExpression(expression: string): string {
  return expression
    .replace(/\d+/g, (n) => groupFormatter.format(Number(n)))
    .replace(/([+−×÷])/g, ' $1 ');
}

export default function AmountInput({
  label,
  value,
  onChange,
  autoOpen = false,
  allowZero = false,
  hideLabel = false,
}: Props) {
  const [open, setOpen] = useState(autoOpen);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<HTMLButtonElement>(null);
  const keypadRef = useRef<HTMLDivElement>(null);
  const valueRef = useRef(value);
  valueRef.current = value;

  const isZero = value === '' || /^0+$/.test(value);
  const amount = amountFromExpression(value);
  const invalid = value !== '' && amount === null && !(allowZero && isZero);
  const hasOperator = /[+−×÷]/.test(value);

  useEffect(() => {
    if (!open) return;
    document.body.classList.add('keypad-open');
    // Lift the field above the keypad once the extra page padding is in place.
    const frame = window.requestAnimationFrame(() => {
      const field = fieldRef.current?.getBoundingClientRect();
      const keypad = keypadRef.current?.getBoundingClientRect();
      if (!field || !keypad) return;
      const overlap = field.bottom + 16 - keypad.top;
      if (overlap > 0) window.scrollBy({ top: overlap, behavior: 'smooth' });
    });

    function onPointerDown(event: PointerEvent) {
      if (!wrapperRef.current?.contains(event.target as Node)) setOpen(false);
    }
    // Physical keyboard support on desktop.
    function onKeyDown(event: KeyboardEvent) {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === 'Enter' || event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
        return;
      }
      const key = /^\d$/.test(event.key) ? event.key : KEYBOARD_MAP[event.key];
      if (!key) return;
      event.preventDefault();
      onChange(pressKey(valueRef.current, key));
    }

    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      document.body.classList.remove('keypad-open');
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onChange]);

  return (
    <div className="amount-input" ref={wrapperRef}>
      {!hideLabel && label && <span className="field-label">{label}</span>}
      <button
        ref={fieldRef}
        type="button"
        className={`amount-field ${open ? 'focused' : ''} ${invalid ? 'invalid' : ''}`}
        onClick={() => setOpen(true)}
        aria-haspopup="true"
        aria-expanded={open}
      >
        {value ? formatExpression(value) : <span className="placeholder">0</span>}
        <span className="currency">₫</span>
      </button>
      <span className={`hint ${invalid ? 'invalid' : ''}`}>
        {invalid
          ? 'Số tiền không hợp lệ'
          : amount !== null && (hasOperator || amount !== Number(value))
            ? `= ${formatVND(amount)}`
            : ' '}
      </span>

      {open && (
        <div className="keypad" role="group" aria-label="Bàn phím số" ref={keypadRef}>
          {/* Calculator screen: what is being typed stays visible even if the field is covered. */}
          <div className="keypad-display" aria-live="polite">
            <span className="keypad-label">{label || 'Số tiền'}</span>
            <span className={`keypad-value ${invalid ? 'invalid' : ''}`}>
              {value ? formatExpression(value) : '0'} ₫
            </span>
            {hasOperator && amount !== null && (
              <span className="keypad-result">= {formatVND(amount)}</span>
            )}
          </div>
          {KEYS.flat().map((key) => (
            <button
              key={key}
              type="button"
              className={`key ${/[+−×÷]/.test(key) ? 'op' : ''}`}
              onClick={() => onChange(pressKey(value, key))}
              aria-label={key === '⌫' ? 'Xoá lùi' : key}
            >
              {key === '⌫' ? <Delete size={22} /> : key}
            </button>
          ))}
          <button type="button" className="key fn" onClick={() => onChange(pressKey(value, 'C'))}>
            C
          </button>
          <button type="button" className="key op" onClick={() => onChange(pressKey(value, '='))}>
            =
          </button>
          <button type="button" className="key done" onClick={() => setOpen(false)}>
            Xong
          </button>
        </div>
      )}
    </div>
  );
}
