import { ValidationError } from './errors';
import { newId } from './id';
import type { AppData, Subcategory, TransactionType } from './types';

/** Built-in top-level category. Icons, colours and budget groups hang off these. */
export interface Category {
  id: string;
  label: string;
}

/** Ordered by how often they are used, so everyday ones sit in the top rows of the picker. */
export const EXPENSE_CATEGORIES: Category[] = [
  { id: 'food', label: 'Ăn uống' },
  { id: 'transport', label: 'Di chuyển' },
  { id: 'shopping', label: 'Mua sắm' },
  { id: 'bills', label: 'Hoá đơn & tiện ích' },
  { id: 'housing', label: 'Nhà cửa' },
  { id: 'entertainment', label: 'Giải trí' },
  { id: 'health', label: 'Sức khoẻ' },
  { id: 'friends', label: 'Bạn bè & người yêu' },
  { id: 'family', label: 'Gia đình' },
  { id: 'education', label: 'Giáo dục' },
  { id: 'travel', label: 'Du lịch' },
  { id: 'gifts', label: 'Quà tặng & từ thiện' },
  { id: 'insurance', label: 'Bảo hiểm' },
  { id: 'fees', label: 'Phí & lệ phí' },
  { id: 'other', label: 'Khác' },
];

export const INCOME_CATEGORIES: Category[] = [
  { id: 'salary', label: 'Lương' },
  { id: 'bonus', label: 'Thưởng' },
  { id: 'gifted', label: 'Được tặng/lì xì' },
  { id: 'interest', label: 'Lãi & lợi nhuận' },
  { id: 'cashback', label: 'Hoàn tiền' },
  { id: 'selling', label: 'Bán đồ' },
  { id: 'other_income', label: 'Thu nhập khác' },
];

/**
 * No longer offered but still understood, so old transactions keep their label.
 * Investments are now an account kind: buying is a transfer, not an expense.
 */
const RETIRED_EXPENSE_CATEGORIES: Category[] = [{ id: 'investment', label: 'Đầu tư' }];

const DEFAULT_SUBCATEGORY_LABELS: Record<string, [string, string][]> = {
  food: [
    ['groceries', 'Đi chợ/siêu thị'],
    ['eating_out', 'Ăn ngoài'],
    ['coffee', 'Cà phê/trà sữa'],
    ['snacks', 'Đồ ăn vặt'],
  ],
  bills: [
    ['electricity', 'Điện'],
    ['water', 'Nước'],
    ['internet', 'Internet'],
    ['phone', 'Điện thoại'],
    ['gas', 'Gas'],
    ['streaming', 'Đăng ký dịch vụ'],
  ],
  housing: [
    ['rent', 'Tiền nhà'],
    ['management_fee', 'Phí quản lý'],
    ['repair', 'Sửa chữa'],
    ['household', 'Đồ gia dụng'],
  ],
  transport: [
    ['fuel', 'Xăng'],
    ['ride_hailing', 'Grab/taxi'],
    ['parking', 'Gửi xe'],
    ['maintenance', 'Bảo dưỡng xe'],
    ['tickets', 'Vé xe/tàu'],
  ],
  shopping: [
    ['clothes', 'Quần áo'],
    ['shoes', 'Giày dép'],
    ['electronics', 'Đồ điện tử'],
    ['cosmetics', 'Mỹ phẩm'],
    ['personal', 'Đồ dùng cá nhân'],
  ],
  entertainment: [
    ['movies', 'Phim'],
    ['games', 'Game'],
    ['sports', 'Thể thao'],
    ['hobbies', 'Sở thích'],
  ],
  travel: [
    ['flights', 'Vé máy bay/xe'],
    ['hotel', 'Khách sạn'],
    ['food', 'Ăn uống'],
    ['activities', 'Vui chơi'],
  ],
  health: [
    ['doctor', 'Khám bệnh'],
    ['medicine', 'Thuốc'],
    ['gym', 'Gym'],
    ['beauty', 'Làm đẹp/cắt tóc'],
  ],
  education: [
    ['tuition', 'Học phí'],
    ['books', 'Sách'],
    ['courses', 'Khoá học'],
  ],
  family: [
    ['parents', 'Bố mẹ'],
    ['children', 'Con cái'],
    ['pets', 'Thú cưng'],
  ],
  friends: [
    ['dating', 'Hẹn hò'],
    ['parties', 'Tiệc/nhậu'],
  ],
  gifts: [
    ['presents', 'Quà'],
    ['ceremonies', 'Hiếu hỷ'],
    ['charity', 'Từ thiện'],
  ],
  insurance: [
    ['health', 'Y tế'],
    ['life', 'Nhân thọ'],
    ['vehicle', 'Xe'],
  ],
  fees: [
    ['bank', 'Phí ngân hàng'],
    ['paylater', 'Phí ví trả sau'],
    ['late', 'Phí trễ hạn'],
    ['interest', 'Lãi vay/lãi thẻ'],
  ],
};

export function defaultSubcategories(): Subcategory[] {
  return Object.entries(DEFAULT_SUBCATEGORY_LABELS).flatMap(([parentId, items]) =>
    items.map(([key, label]) => ({ id: `${parentId}.${key}`, parentId, label })),
  );
}

export function categoriesFor(type: TransactionType): Category[] {
  if (type === 'transfer') return [];
  return type === 'expense' ? EXPENSE_CATEGORIES : INCOME_CATEGORIES;
}

const ALL_CATEGORIES = [...EXPENSE_CATEGORIES, ...RETIRED_EXPENSE_CATEGORIES, ...INCOME_CATEGORIES];

export function findCategory(id: string): Category | undefined {
  return ALL_CATEGORIES.find((c) => c.id === id);
}

export function categoryType(id: string): TransactionType | undefined {
  if ([...EXPENSE_CATEGORIES, ...RETIRED_EXPENSE_CATEGORIES].some((c) => c.id === id)) {
    return 'expense';
  }
  if (INCOME_CATEGORIES.some((c) => c.id === id)) return 'income';
  return undefined;
}

export function visibleSubcategories(data: AppData, parentId: string): Subcategory[] {
  return data.subcategories.filter((s) => s.parentId === parentId && !s.hidden);
}

/** Top-level category id of a transaction's categoryId, which may be a subcategory. */
export function parentCategoryId(data: AppData, categoryId: string): string {
  return data.subcategories.find((s) => s.id === categoryId)?.parentId ?? categoryId;
}

/** "Cà phê/trà sữa" for a subcategory, "Ăn uống" for a top-level category. */
export function categoryLabel(data: AppData, categoryId: string): string {
  const sub = data.subcategories.find((s) => s.id === categoryId);
  if (sub) return sub.label;
  return findCategory(categoryId)?.label ?? categoryId;
}

// ---------- Editing subcategories ----------

function validateLabel(data: AppData, parentId: string, label: string, ignoreId?: string): string {
  const trimmed = label.trim();
  if (!trimmed) throw new ValidationError('Tên danh mục không được để trống.');
  const duplicate = data.subcategories.some(
    (s) =>
      s.parentId === parentId &&
      !s.hidden &&
      s.id !== ignoreId &&
      s.label.toLowerCase() === trimmed.toLowerCase(),
  );
  if (duplicate) throw new ValidationError(`Đã có danh mục "${trimmed}".`);
  return trimmed;
}

export function addSubcategory(
  data: AppData,
  parentId: string,
  label: string,
  id: string = newId(),
): AppData {
  if (!findCategory(parentId)) throw new ValidationError('Không tìm thấy danh mục cha.');
  const valid = validateLabel(data, parentId, label);
  return { ...data, subcategories: [...data.subcategories, { id, parentId, label: valid }] };
}

export function renameSubcategory(data: AppData, id: string, label: string): AppData {
  const sub = data.subcategories.find((s) => s.id === id);
  if (!sub) throw new ValidationError('Không tìm thấy danh mục.');
  const valid = validateLabel(data, sub.parentId, label, id);
  return {
    ...data,
    subcategories: data.subcategories.map((s) => (s.id === id ? { ...s, label: valid } : s)),
  };
}

/** Deletes an unused subcategory; hides one that transactions still reference. */
export function removeSubcategory(data: AppData, id: string): AppData {
  const inUse = data.transactions.some((t) => t.categoryId === id);
  return {
    ...data,
    subcategories: inUse
      ? data.subcategories.map((s) => (s.id === id ? { ...s, hidden: true } : s))
      : data.subcategories.filter((s) => s.id !== id),
  };
}

export function restoreSubcategory(data: AppData, id: string): AppData {
  const sub = data.subcategories.find((s) => s.id === id);
  if (!sub) return data;
  validateLabel(data, sub.parentId, sub.label, id);
  return {
    ...data,
    subcategories: data.subcategories.map((s) => (s.id === id ? { ...s, hidden: false } : s)),
  };
}
