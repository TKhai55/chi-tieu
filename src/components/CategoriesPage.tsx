import { ChevronRight, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import {
  addSubcategory,
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
  removeSubcategory,
  renameSubcategory,
  restoreSubcategory,
  type Category,
} from '../categories';
import {
  BUDGET_GROUP_LABELS,
  budgetGroupOf,
  defaultBudgetGroup,
  setBudgetGroup,
  type BudgetGroup,
} from '../budgetGroups';
import { ValidationError } from '../errors';
import { categoryIcon, IconBadge, subcategoryIcon } from '../icons';
import type { AppData, Subcategory } from '../types';
import { useDialogs } from './Dialogs';

const GROUPS: BudgetGroup[] = ['flexible', 'fixed', 'off_budget'];

interface Props {
  data: AppData;
  onChange: (data: AppData) => void;
}

function NameForm({
  initial,
  placeholder,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  initial: string;
  placeholder: string;
  submitLabel: string;
  onSubmit: (label: string) => boolean;
  onCancel?: () => void;
}) {
  const [label, setLabel] = useState(initial);
  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (onSubmit(label) && !onCancel) setLabel('');
  }
  return (
    <form className="inline-form" onSubmit={handleSubmit}>
      <input
        aria-label={placeholder}
        placeholder={placeholder}
        value={label}
        onChange={(e) => setLabel(e.target.value)}
        autoFocus={!!onCancel}
      />
      <button type="submit" className="primary">
        {submitLabel}
      </button>
      {onCancel && (
        <button type="button" onClick={onCancel}>
          Huỷ
        </button>
      )}
    </form>
  );
}

export default function CategoriesPage({ data, onChange }: Props) {
  const { confirm, toast } = useDialogs();
  const [openId, setOpenId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function apply(change: () => AppData): boolean {
    try {
      onChange(change());
      setError(null);
      return true;
    } catch (e) {
      if (e instanceof ValidationError) {
        setError(e.message);
        return false;
      }
      throw e;
    }
  }

  async function handleRemove(sub: Subcategory) {
    const inUse = data.transactions.some((t) => t.categoryId === sub.id);
    const ok = await confirm({
      title: inUse ? `Ẩn danh mục "${sub.label}"?` : `Xoá danh mục "${sub.label}"?`,
      message: inUse
        ? 'Danh mục này đã có giao dịch nên sẽ được ẩn đi, giao dịch cũ vẫn giữ nguyên. Có thể hiện lại sau.'
        : undefined,
      confirmLabel: inUse ? 'Ẩn danh mục' : 'Xoá danh mục',
      destructive: true,
    });
    if (ok && apply(() => removeSubcategory(data, sub.id))) {
      toast(inUse ? `Đã ẩn "${sub.label}"` : `Đã xoá "${sub.label}"`);
    }
  }

  function groupSelect(id: string, parentId: string | null) {
    const overrides = data.budget.groupOverrides;
    const inherited = parentId ? budgetGroupOf(data, parentId) : defaultBudgetGroup(data, id);
    return (
      <select
        className="group-select"
        aria-label="Nhóm budget"
        value={overrides[id] ?? ''}
        onChange={(e) => {
          const value = e.target.value as BudgetGroup | '';
          onChange(setBudgetGroup(data, id, value === '' ? null : value));
        }}
      >
        <option value="">
          {parentId ? 'Theo mục cha' : 'Mặc định'} ({BUDGET_GROUP_LABELS[inherited]})
        </option>
        {GROUPS.map((g) => (
          <option key={g} value={g}>
            {BUDGET_GROUP_LABELS[g]}
          </option>
        ))}
      </select>
    );
  }

  function renderParent(category: Category, isExpense: boolean) {
    const subs = data.subcategories.filter((s) => s.parentId === category.id);
    const visible = subs.filter((s) => !s.hidden);
    const hidden = subs.filter((s) => s.hidden);
    const open = openId === category.id;

    return (
      <li key={category.id} className={open ? 'expanded' : ''}>
        <button
          type="button"
          className="list-row row-button"
          aria-expanded={open}
          onClick={() => {
            setOpenId(open ? null : category.id);
            setRenamingId(null);
            setError(null);
          }}
        >
          <IconBadge style={categoryIcon(category.id)} />
          <div className="row-main">
            <div>{category.label}</div>
            <div className="muted">
              {isExpense && `${BUDGET_GROUP_LABELS[budgetGroupOf(data, category.id)]} · `}
              {visible.length > 0 ? visible.map((s) => s.label).join(', ') : 'Chưa có danh mục con'}
            </div>
          </div>
          <ChevronRight size={18} className={`chevron ${open ? 'open' : ''}`} aria-hidden="true" />
        </button>

        {open && (
          <div className="sub-panel">
            {error && <p className="message error">{error}</p>}
            {isExpense && (
              <label className="group-row">
                <span>Nhóm budget</span>
                {groupSelect(category.id, null)}
              </label>
            )}
            <ul className="sub-list">
              {visible.map((sub) =>
                renamingId === sub.id ? (
                  <li key={sub.id}>
                    <NameForm
                      initial={sub.label}
                      placeholder="Tên danh mục con"
                      submitLabel="Lưu"
                      onSubmit={(label) => {
                        const ok = apply(() => renameSubcategory(data, sub.id, label));
                        if (ok) setRenamingId(null);
                        return ok;
                      }}
                      onCancel={() => setRenamingId(null)}
                    />
                  </li>
                ) : (
                  <li key={sub.id} className="list-row">
                    <span className="sub-name">
                      <IconBadge style={subcategoryIcon(sub.id, category.id)} size={26} />
                      {sub.label}
                    </span>
                    <div className="row-actions">
                      {isExpense && groupSelect(sub.id, category.id)}
                      <button
                        type="button"
                        className="icon-button"
                        aria-label={`Đổi tên ${sub.label}`}
                        onClick={() => setRenamingId(sub.id)}
                      >
                        <Pencil size={16} />
                      </button>
                      <button
                        type="button"
                        className="icon-button danger"
                        aria-label={`Xoá ${sub.label}`}
                        onClick={() => handleRemove(sub)}
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </li>
                ),
              )}
            </ul>
            <NameForm
              initial=""
              placeholder="Thêm danh mục con"
              submitLabel="Thêm"
              onSubmit={(label) => apply(() => addSubcategory(data, category.id, label))}
            />
            {hidden.length > 0 && (
              <div className="hidden-subs">
                <span className="muted">Đã ẩn (vẫn có giao dịch):</span>
                {hidden.map((sub) => (
                  <button
                    key={sub.id}
                    type="button"
                    className="chip-button"
                    onClick={() => apply(() => restoreSubcategory(data, sub.id))}
                  >
                    <Plus size={14} aria-hidden="true" /> {sub.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </li>
    );
  }

  return (
    <section>
      <h3>Danh mục chi</h3>
      <ul className="list">{EXPENSE_CATEGORIES.map((c) => renderParent(c, true))}</ul>
      <h3>Danh mục thu</h3>
      <ul className="list">{INCOME_CATEGORIES.map((c) => renderParent(c, false))}</ul>
    </section>
  );
}
