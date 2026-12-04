import { Plus, Zap } from 'lucide-react';
import { categoryIcon, IconBadge, subcategoryIcon, TRANSFER_ICON } from '../icons';
import { parentCategoryId } from '../categories';
import { suggestTemplates, type TemplateInput } from '../templates';
import type { AppData, QuickTemplate } from '../types';

interface Props {
  data: AppData;
  onUse: (template: QuickTemplate) => void;
  onAddSuggestion: (input: TemplateInput & { label: string }) => void;
}

function iconFor(data: AppData, t: { type: string; categoryId: string }) {
  if (t.type === 'transfer') return TRANSFER_ICON;
  const parent = parentCategoryId(data, t.categoryId);
  return parent === t.categoryId ? categoryIcon(parent) : subcategoryIcon(t.categoryId, parent);
}

/** Quick templates as one-tap chips, plus suggestions from repeated expenses. */
export default function QuickBar({ data, onUse, onAddSuggestion }: Props) {
  const suggestions = data.templates.length < 6 ? suggestTemplates(data, 6 - data.templates.length) : [];
  if (data.templates.length === 0 && suggestions.length === 0) return null;
  return (
    <div className="quick-bar" role="group" aria-label="Mẫu nhanh">
      <span className="quick-title">
        <Zap size={14} aria-hidden="true" /> Mẫu nhanh
      </span>
      <div className="quick-chips">
        {data.templates.map((t) => (
          <button key={t.id} type="button" className="quick-chip" onClick={() => onUse(t)}>
            <IconBadge style={iconFor(data, t)} size={24} />
            <span>{t.label}</span>
          </button>
        ))}
        {suggestions.map((s) => (
          <button
            key={`${s.categoryId}|${s.sourceId}|${s.amount}`}
            type="button"
            className="quick-chip suggestion"
            title="Gợi ý từ các khoản bạn hay ghi: bấm để lưu thành mẫu"
            onClick={() => onAddSuggestion(s as TemplateInput & { label: string })}
          >
            <Plus size={14} aria-hidden="true" />
            <span>{s.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
