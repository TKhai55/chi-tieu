import { Table2 } from 'lucide-react';
import { useState } from 'react';
import { formatCompactVND, formatVND } from '../format';
import { formatPeriod } from '../periods';
import type { RangeTotals } from '../ranges';

interface Props {
  history: RangeTotals[];
  /** Key of the column to highlight (the range on screen), if it is one of them. */
  selectedKey: string;
  /** "kỳ", "tuần", "tháng": the title says "6 tháng gần nhất". */
  unit: string;
  /** Title instead of "Thu chi N <unit> gần nhất" (e.g. the months of a year). */
  title?: string;
  onSelect: (column: RangeTotals) => void;
}

const WIDTH = 340;
const HEIGHT = 180;
const PAD = { top: 12, right: 8, bottom: 24, left: 40 };
const BAR_WIDTH = 14;
const BAR_GAP = 2;
const RADIUS = 4;

/** Rounded "nice" axis maximum: 1, 2, 2.5, 5 × 10^n. */
function niceMax(value: number): number {
  if (value <= 0) return 1_000_000;
  const exponent = Math.floor(Math.log10(value));
  const base = 10 ** exponent;
  for (const step of [1, 2, 2.5, 5, 10]) if (step * base >= value) return step * base;
  return 10 * base;
}

/** Column with a 4px rounded top and a square base on the baseline. */
function columnPath(x: number, y: number, width: number, height: number): string {
  if (height <= 0) return '';
  const r = Math.min(RADIUS, height, width / 2);
  const bottom = y + height;
  return [
    `M${x},${bottom}`,
    `V${y + r}`,
    `Q${x},${y} ${x + r},${y}`,
    `H${x + width - r}`,
    `Q${x + width},${y} ${x + width},${y + r}`,
    `V${bottom}`,
    'Z',
  ].join(' ');
}

export default function HistoryChart({ history, selectedKey, unit, title, onSelect }: Props) {
  const [hovered, setHovered] = useState<number | null>(null);
  const [showTable, setShowTable] = useState(false);

  const max = niceMax(Math.max(...history.flatMap((h) => [h.income, h.expense])));
  const plotWidth = WIDTH - PAD.left - PAD.right;
  const plotHeight = HEIGHT - PAD.top - PAD.bottom;
  const slot = plotWidth / history.length;
  // Twelve months leave narrow slots: bars shrink so neighbours never touch.
  const barWidth = Math.min(BAR_WIDTH, (slot - 6 - BAR_GAP) / 2);
  const y = (value: number) => PAD.top + plotHeight - (value / max) * plotHeight;
  const ticks = [0, max / 2, max];
  const active = hovered ?? history.findIndex((h) => h.key === selectedKey);
  const activeItem = active >= 0 ? history[active] : null;

  return (
    <div className="chart-card card">
      <div className="chart-header">
        <h3 className="card-title">{title ?? `Thu chi ${history.length} ${unit} gần nhất`}</h3>
        <button
          type="button"
          className={`icon-button ${showTable ? 'active' : ''}`}
          aria-pressed={showTable}
          aria-label="Xem dạng bảng"
          onClick={() => setShowTable(!showTable)}
        >
          <Table2 size={16} />
        </button>
      </div>
      {!showTable && <p className="muted chart-hint">Bấm vào một cột để xem {unit} đó.</p>}

      {showTable && (
        <div className="legend" aria-hidden="true">
          <span>
            <i className="swatch income" /> Thu
          </span>
          <span>
            <i className="swatch expense" /> Chi
          </span>
        </div>
      )}

      {showTable ? (
        <table className="data-table">
          <thead>
            <tr>
              <th>{unit[0].toUpperCase() + unit.slice(1)}</th>
              <th>Thu</th>
              <th>Chi</th>
            </tr>
          </thead>
          <tbody>
            {history.map((h) => (
              <tr key={h.key}>
                <td>{formatPeriod(h)}</td>
                <td>{formatVND(h.income)}</td>
                <td>{formatVND(h.expense)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <>
          <div className="chart-readout" aria-live="polite">
            {activeItem && (
              <>
                <span className="muted">{formatPeriod(activeItem)}</span>
                <span>
                  <i className="swatch income" /> Thu <strong>{formatVND(activeItem.income)}</strong>
                </span>
                <span>
                  <i className="swatch expense" /> Chi <strong>{formatVND(activeItem.expense)}</strong>
                </span>
              </>
            )}
          </div>
          <svg
            className="history-chart"
            viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
            role="img"
            aria-label={`Biểu đồ cột thu và chi theo ${unit}`}
            onPointerLeave={() => setHovered(null)}
          >
            {ticks.map((t) => (
              <g key={t}>
                <line className="grid" x1={PAD.left} x2={WIDTH - PAD.right} y1={y(t)} y2={y(t)} />
                <text className="axis" x={PAD.left - 6} y={y(t)} textAnchor="end" dominantBaseline="middle">
                  {formatCompactVND(t)}
                </text>
              </g>
            ))}
            {history.map((h, i) => {
              const center = PAD.left + slot * i + slot / 2;
              const incomeX = center - BAR_GAP / 2 - barWidth;
              const expenseX = center + BAR_GAP / 2;
              return (
                <g key={h.key} className={`${i === active ? 'active' : ''} ${h.key === selectedKey ? 'selected' : ''}`}>
                  {i === active && (
                    <rect
                      className="column-highlight"
                      x={PAD.left + slot * i + 2}
                      y={PAD.top}
                      width={slot - 4}
                      height={plotHeight}
                      rx={6}
                    />
                  )}
                  <path className="bar income" d={columnPath(incomeX, y(h.income), barWidth, y(0) - y(h.income))} />
                  <path className="bar expense" d={columnPath(expenseX, y(h.expense), barWidth, y(0) - y(h.expense))} />
                  <text className="axis" x={center} y={HEIGHT - 6} textAnchor="middle">
                    {h.label}
                  </text>
                  {/* Hit target: the whole column slot, larger than the bars. */}
                  <rect
                    className="hit"
                    x={PAD.left + slot * i}
                    y={0}
                    width={slot}
                    height={HEIGHT}
                    tabIndex={0}
                    role="button"
                    aria-label={`${formatPeriod(h)}: thu ${formatVND(h.income)}, chi ${formatVND(h.expense)}`}
                    onPointerEnter={() => setHovered(i)}
                    onFocus={() => setHovered(i)}
                    onBlur={() => setHovered(null)}
                    onClick={() => onSelect(h)}
                  />
                </g>
              );
            })}
            <line className="baseline" x1={PAD.left} x2={WIDTH - PAD.right} y1={y(0)} y2={y(0)} />
          </svg>
        </>
      )}
    </div>
  );
}
