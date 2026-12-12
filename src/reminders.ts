import { accountBalances } from './balances';
import { allowance, balancePlan, categoryLimits, mondayOf, WARNING_RATIO } from './budget';
import { categoryLabel, parentCategoryId } from './categories';
import { topUpNeeds } from './credit';
import { lastDebtActivity, people, STALE_DEBT_DAYS } from './debts';
import { formatVND } from './format';
import { expectedPayday } from './payday';
import { addDays, periodOf, shiftKey } from './periods';
import { openOccurrences } from './recurring';
import { isCredit } from './sources';
import { statementInfo } from './statements';
import { termStatus } from './termDeposits';
import type { AppData } from './types';

/** One notification on one day (sent in the morning). */
export interface Reminder {
  date: string;
  title: string;
  body: string;
  /** Same tag = same notification: a repeat replaces it instead of piling up. */
  tag: string;
}

/** How far ahead reminders are scheduled; the app sends a fresh list whenever data changes. */
export const SCHEDULE_DAYS = 35;
/** Card payments are reminded this many days before the due date, and on the day. */
export const CARD_NOTICE_DAYS = 3;
const MAX_REMINDERS = 100;
/** A salary recorded this close to payday counts as that payday's. */
const SALARY_EARLY_DAYS = 7;

function ddmm(iso: string): string {
  return `${iso.slice(8)}/${iso.slice(5, 7)}`;
}

/** Everything worth a notification from tomorrow (or today) until SCHEDULE_DAYS ahead. */
export function scheduledReminders(data: AppData, today: string): Reminder[] {
  const until = addDays(today, SCHEDULE_DAYS);
  const list: Reminder[] = [];
  const add = (r: Reminder) => {
    if (r.date >= today && r.date <= until) list.push(r);
  };
  const cardDays = (due: string) => [addDays(due, -CARD_NOTICE_DAYS), due];

  // Payday: record the salary to start the new period.
  const current = periodOf(data.settings, today).key;
  for (const key of [current, shiftKey(current, 1), shiftKey(current, 2)]) {
    const payday = expectedPayday(data, key);
    const paid = data.transactions.some(
      (t) =>
        t.type === 'income' &&
        parentCategoryId(data, t.categoryId) === 'salary' &&
        t.date >= addDays(payday.expected, -SALARY_EARLY_DAYS) &&
        t.date <= addDays(payday.expected, SALARY_EARLY_DAYS),
    );
    if (paid) continue;
    add({
      date: payday.expected,
      title: 'Hôm nay có lương?',
      body: 'Nhập lương để bắt đầu kỳ mới và xem tổng kết kỳ vừa rồi.',
      tag: `salary:${key}`,
    });
  }

  // Card statements: what is still owed, and what the open cycle owes so far.
  for (const card of data.sources) {
    if (card.archived || !isCredit(card.kind)) continue;
    const info = statementInfo(data, card, today);
    if (!info) continue;
    if (info.remaining > 0 && info.dueDate) {
      for (const date of cardDays(info.dueDate)) {
        add({
          date,
          title: `Trả thẻ ${card.name}`,
          body: `Còn ${formatVND(info.remaining)}, hạn ${date === info.dueDate ? 'hôm nay' : ddmm(info.dueDate)}.`,
          tag: `card:${card.id}:${date}`,
        });
      }
    }
    if (info.cycleOwed > 0 && info.cycleDueDate) {
      for (const date of cardDays(info.cycleDueDate)) {
        add({
          date,
          title: `Trả thẻ ${card.name}`,
          body: `Khoảng ${formatVND(info.cycleOwed)} (sao kê ${ddmm(info.cycleEnd)}), hạn ${
            date === info.cycleDueDate ? 'hôm nay' : ddmm(info.cycleDueDate)
          }. Mở app để xem số chính xác.`,
          tag: `card:${card.id}:${date}`,
        });
      }
    }
  }

  // Money still to move into the account that pays a card: remind tomorrow morning.
  for (const need of topUpNeeds(data)) {
    add({
      date: addDays(today, 1),
      title: `Nạp tiền vào ${need.payer.name}`,
      body: `${need.reserve ? 'Cần chuyển' : 'Còn thiếu'} ${formatVND(need.short)} để trả ${need.cards.map((c) => c.name).join(', ')}.`,
      tag: `topup:${need.payer.id}`,
    });
  }

  // Recurring items on their due day.
  for (const o of openOccurrences(data, today, until)) {
    add({
      date: o.date,
      title: `${o.rule.label} đến hạn`,
      body: `${o.rule.estimated ? 'Khoảng ' : ''}${formatVND(o.rule.amount)}. Mở app để ghi hoặc bỏ qua.`,
      tag: `recurring:${o.rule.id}:${o.date}`,
    });
  }

  // Agreed payback dates.
  const balances = accountBalances(data);
  for (const person of people(data)) {
    const balance = balances[person.id];
    if (!person.dueDate || balance === 0) continue;
    add({
      date: person.dueDate,
      title: 'Hẹn trả nợ hôm nay',
      body:
        balance > 0
          ? `${person.name} hẹn trả bạn ${formatVND(balance)}.`
          : `Bạn hẹn trả ${person.name} ${formatVND(-balance)}.`,
      tag: `debt:${person.id}`,
    });
  }

  // Term deposits on their maturity day.
  for (const account of data.sources) {
    const status = termStatus(data, account, today);
    if (!status) continue;
    add({
      date: status.maturity,
      title: `Sổ tiết kiệm đáo hạn: ${account.name}`,
      body: `Lãi khoảng ${formatVND(status.interest)}. Mở app để tái tục hoặc tất toán.`,
      tag: `term:${account.id}:${status.maturity}`,
    });
  }

  // Debts with no agreed date: a nudge every month nothing happens.
  for (const person of people(data)) {
    const balance = balances[person.id];
    if (person.dueDate || balance === 0) continue;
    const last = lastDebtActivity(data, person.id, today);
    for (let days = STALE_DEBT_DAYS; addDays(last, days) <= until; days += STALE_DEBT_DAYS) {
      add({
        date: addDays(last, days),
        title: 'Nhắc nợ',
        body:
          balance > 0
            ? `${person.name} còn nợ bạn ${formatVND(balance)}, đã ${days} ngày.`
            : `Bạn còn nợ ${person.name} ${formatVND(-balance)}, đã ${days} ngày.`,
        tag: `debt-stale:${person.id}`,
      });
    }
  }

  for (const r of budgetReminders(data, today)) add(r);

  return list.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)).slice(0, MAX_REMINDERS);
}

// ---------- Budget ----------

/** This week's money in either kind of budget; null without one. */
function weekMoney(data: AppData, day: string) {
  return data.budget.mode === 'balance' ? balancePlan(data, day) : allowance(data, periodOf(data.settings, day), day);
}

/** The data as it stood at the end of `day`. */
const upTo = (data: AppData, day: string): AppData => ({
  ...data,
  transactions: data.transactions.filter((t) => t.date <= day),
});

/**
 * The new week's money on Monday morning, and a note the morning after the week's money or a
 * category's limit ran low or out (once: dated the day after it happened).
 */
export function budgetReminders(data: AppData, today: string): Reminder[] {
  const list: Reminder[] = [];
  const period = periodOf(data.settings, today);
  const week = weekMoney(data, today);
  if (week) {
    if (week.weekRemaining < 0) {
      for (let day = week.weekStart; day <= today && day < week.weekEnd; day = addDays(day, 1)) {
        const then = weekMoney(upTo(data, day), day);
        if (!then || then.weekRemaining >= 0) continue;
        list.push({
          date: addDays(day, 1),
          title: 'Tuần này đã tiêu quá',
          body: `Quá ${formatVND(-week.weekRemaining)} so với ${formatVND(week.weekAllowance)} của tuần. Các tuần sau sẽ ít lại.`,
          tag: `budget-week-over:${week.weekStart}`,
        });
        break;
      }
    }
    // Next Monday, as it will be if nothing more is spent before then.
    const monday = addDays(mondayOf(today), 7);
    const next = periodOf(data.settings, monday).key === period.key ? weekMoney(data, monday) : null;
    if (next && next.weekStart === monday) {
      list.push(
        next.weekAllowance > 0
          ? {
              date: monday,
              title: `Tuần này tiêu được ${formatVND(next.weekAllowance)}`,
              body: `Từ ${ddmm(next.weekStart)} đến ${ddmm(next.weekEnd)}. Tuần nào tiêu ít thì tuần sau được nhiều hơn.`,
              tag: `budget-week:${monday}`,
            }
          : {
              date: monday,
              title: 'Tiền tiêu tới kỳ lương đã hết',
              body: 'Mở app xem còn khoản nào cần giữ lại.',
              tag: `budget-week:${monday}`,
            },
      );
    }
  }

  for (const limit of categoryLimits(data, period)) {
    if (limit.status === 'ok') continue;
    const threshold = limit.status === 'over' ? limit.limit + 1 : limit.limit * WARNING_RATIO;
    const spending = data.transactions
      .filter(
        (t) =>
          t.type === 'expense' &&
          t.date >= period.start &&
          t.date <= period.end &&
          parentCategoryId(data, t.categoryId) === limit.categoryId,
      )
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    let sum = 0;
    const crossed = spending.find((t) => (sum += t.amount) >= threshold)?.date;
    if (!crossed) continue;
    const name = categoryLabel(data, limit.categoryId);
    list.push({
      date: addDays(crossed, 1),
      title:
        limit.status === 'over'
          ? `Vượt budget ${name}`
          : `${name}: đã dùng ${Math.round((limit.spent / limit.limit) * 100)}% budget`,
      body:
        limit.status === 'over'
          ? `Đã chi ${formatVND(limit.spent)} / ${formatVND(limit.limit)} kỳ này.`
          : `Còn ${formatVND(limit.limit - limit.spent)} tới hết ${ddmm(period.end)}.`,
      tag: `budget-cat:${limit.categoryId}:${period.key}`,
    });
  }
  return list;
}
