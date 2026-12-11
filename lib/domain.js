export const STATUSES = ['nova', 'agendada', 'em_andamento', 'aguardando', 'concluida', 'cancelada'];
export const DIRECTIONS = ['nenhum', 'pagar', 'receber', 'reembolsar', 'ratear'];
export const RECURRENCES = ['nenhuma', 'diaria', 'semanal', 'mensal'];

export function isActiveStatus(status) {
  return !['concluida', 'cancelada'].includes(status);
}

export function dateOnly(value) {
  if (!value) return '';
  const text = String(value);
  return /^\d{4}-\d{2}-\d{2}/.test(text) ? text.slice(0, 10) : '';
}

export function todayISO(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseDateOnly(value) {
  const text = dateOnly(value);
  if (!text) return null;
  const date = new Date(`${text}T12:00:00Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function addDays(value, days) {
  const date = parseDateOnly(value);
  if (!date) return '';
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function addMonths(value, months) {
  const date = parseDateOnly(value);
  if (!date) return '';
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, lastDay));
  return date.toISOString().slice(0, 10);
}

export function nextRecurrenceDate(value, recurrence) {
  if (recurrence === 'diaria') return addDays(value, 1);
  if (recurrence === 'semanal') return addDays(value, 7);
  if (recurrence === 'mensal') return addMonths(value, 1);
  return '';
}

export function daysBetween(startValue, endValue) {
  const start = parseDateOnly(startValue);
  const end = parseDateOnly(endValue);
  if (!start || !end) return 0;
  return Math.round((end.getTime() - start.getTime()) / 86400000);
}

export function waitingDays(pendency, today) {
  const since = pendency.waitingSince || pendency.updatedAt || pendency.createdAt;
  if (!since) return 0;
  return Math.max(0, daysBetween(dateOnly(since), today));
}

export function summarize({ pendencies = [], transactions = [] }, todayValue = todayISO()) {
  const today = dateOnly(todayValue) || todayISO();
  const next7 = addDays(today, 7);
  const active = pendencies.filter((item) => isActiveStatus(item.status));
  const overdue = active.filter((item) => item.dueAt && item.dueAt < today);
  const dueToday = active.filter((item) => item.dueAt === today);
  const waiting = active.filter((item) => item.status === 'aguardando');
  const longWaiting = waiting.filter((item) => waitingDays(item, today) >= 3);

  const sum = (items) => items.reduce((total, item) => total + (Number(item.amountCents) || 0), 0);
  const payableItems = active.filter((item) => ['pagar', 'reembolsar'].includes(item.direction));
  const receivableItems = active.filter((item) => item.direction === 'receber');

  return {
    today,
    activeCount: active.length,
    overdueCount: overdue.length,
    dueTodayCount: dueToday.length,
    waitingCount: waiting.length,
    longWaitingCount: longWaiting.length,
    payableOverdueCents: sum(overdue.filter((item) => payableItems.includes(item))),
    payableNext7Cents: sum(payableItems.filter((item) => item.dueAt && item.dueAt <= next7)),
    receivableOverdueCents: sum(overdue.filter((item) => receivableItems.includes(item))),
    receivableCount: receivableItems.length,
    splitCount: active.filter((item) => item.direction === 'ratear').length,
    transactionsCount: transactions.length,
    paidCents: transactions.filter((item) => item.kind === 'pagamento').reduce((total, item) => total + (Number(item.amountCents) || 0), 0),
    receivedCents: transactions.filter((item) => item.kind === 'recebimento').reduce((total, item) => total + (Number(item.amountCents) || 0), 0),
  };
}

export function computeSettlement(participants = []) {
  const balances = participants
    .map((participant) => ({
      name: String(participant.name || 'Sem nome'),
      balanceCents: (Number(participant.paidCents) || 0) - (Number(participant.shareCents) || 0),
    }))
    .filter((item) => item.balanceCents !== 0);

  const debtors = balances
    .filter((item) => item.balanceCents < 0)
    .map((item) => ({ ...item, balanceCents: -item.balanceCents }))
    .sort((a, b) => b.balanceCents - a.balanceCents);
  const creditors = balances
    .filter((item) => item.balanceCents > 0)
    .sort((a, b) => b.balanceCents - a.balanceCents);
  const transfers = [];

  while (debtors.length && creditors.length) {
    const debtor = debtors[0];
    const creditor = creditors[0];
    const amountCents = Math.min(debtor.balanceCents, creditor.balanceCents);
    if (amountCents > 0) {
      transfers.push({ from: debtor.name, to: creditor.name, amountCents });
    }
    debtor.balanceCents -= amountCents;
    creditor.balanceCents -= amountCents;
    if (debtor.balanceCents === 0) debtors.shift();
    if (creditor.balanceCents === 0) creditors.shift();
  }

  return transfers;
}

export function validateSplit(amountCents, participants = []) {
  if (!participants.length) return 'Adicione participantes ao rateio.';
  if (participants.some((item) => !String(item.name || '').trim())) return 'Todo participante precisa de nome.';
  if (participants.some((item) => Number(item.shareCents) < 0 || Number(item.paidCents) < 0)) {
    return 'Valores do rateio não podem ser negativos.';
  }
  const totalShares = participants.reduce((total, item) => total + (Number(item.shareCents) || 0), 0);
  const totalPaid = participants.reduce((total, item) => total + (Number(item.paidCents) || 0), 0);
  if (amountCents > 0 && totalShares !== amountCents) return 'A soma das partes precisa ser igual ao valor total.';
  if (amountCents > 0 && totalPaid > amountCents) return 'O total já pago não pode passar do valor do rateio.';
  return '';
}

function annualToMonthlyRate(annualPercent) {
  const annual = Number(annualPercent) || 0;
  if (annual <= -100) return 0;
  return Math.pow(1 + annual / 100, 1 / 12) - 1;
}

function incomeTaxPercentForMonths(months) {
  if (months <= 6) return 22.5;
  if (months <= 12) return 20;
  if (months <= 24) return 17.5;
  return 15;
}

export function simulateInvestment({
  amountCents = 0,
  months = 12,
  cdiPercentYear = 10,
  selicPercentYear = 10,
  ipcaPercentYear = 4.5,
  ipcaSpreadPercentYear = 6,
  cdbPercentOfCdi = 100,
  lciPercentOfCdi = 90,
} = {}) {
  const principal = Math.max(0, Math.trunc(Number(amountCents) || 0));
  const termMonths = Math.max(1, Math.trunc(Number(months) || 1));
  const taxPercent = incomeTaxPercentForMonths(termMonths);
  const make = (annualPercent, taxed, guarantee) => {
    const monthly = annualToMonthlyRate(annualPercent);
    const grossFinal = Math.round(principal * Math.pow(1 + monthly, termMonths));
    const profit = Math.max(0, grossFinal - principal);
    const taxCents = taxed ? Math.round(profit * taxPercent / 100) : 0;
    return {
      annualPercent: Number(Number(annualPercent).toFixed(4)),
      monthlyPercent: Number((monthly * 100).toFixed(4)),
      grossFinalCents: grossFinal,
      profitCents: profit,
      taxCents,
      netFinalCents: grossFinal - taxCents,
      netProfitCents: profit - taxCents,
      guarantee,
    };
  };

  return {
    principalCents: principal,
    months: termMonths,
    taxPercent,
    products: {
      cdbDiario: make((Number(cdiPercentYear) || 0) * (Number(cdbPercentOfCdi) || 0) / 100, true, principal > 25000000 ? 'FGC até R$ 250 mil por CPF/instituição' : 'FGC até R$ 250 mil por CPF/instituição'),
      tesouroSelic: make(selicPercentYear, true, 'Tesouro Nacional'),
      lciLca: make((Number(cdiPercentYear) || 0) * (Number(lciPercentOfCdi) || 0) / 100, false, 'FGC até R$ 250 mil por CPF/instituição'),
      tesouroIpca: make(((1 + (Number(ipcaPercentYear) || 0) / 100) * (1 + (Number(ipcaSpreadPercentYear) || 0) / 100) - 1) * 100, true, 'Tesouro Nacional; atenção à oscilação antes do vencimento'),
    },
  };
}

export function simulateDebtPayoff(debts = [], { extraCents = 0, strategy = 'avalanche', maxMonths = 600 } = {}) {
  const state = debts
    .filter((debt) => debt && Number(debt.balanceCents) > 0)
    .map((debt) => ({
      id: debt.id || debt.name,
      name: debt.name || 'Dívida',
      balanceCents: Math.trunc(Number(debt.balanceCents) || 0),
      minPaymentCents: Math.max(0, Math.trunc(Number(debt.minPaymentCents) || 0)),
      monthlyRatePercent: Math.max(0, Number(debt.aprPercent ?? debt.monthlyRatePercent) || 0),
      payoffMonth: null,
    }));
  const minimumBudget = state.reduce((sum, debt) => sum + debt.minPaymentCents, 0);
  const monthlyBudget = Math.max(0, Math.trunc(Number(extraCents) || 0)) + minimumBudget;
  let totalInterestCents = 0;

  for (let month = 1; month <= maxMonths; month += 1) {
    const active = state.filter((debt) => debt.balanceCents > 0);
    if (!active.length) {
      return { months: month - 1, debtFreeMonth: month - 1, totalInterestCents, monthlyBudgetCents: monthlyBudget, strategy, payoff: Object.fromEntries(state.map((d) => [d.id, d.payoffMonth])), feasible: true };
    }

    for (const debt of active) {
      const interest = Math.round(debt.balanceCents * debt.monthlyRatePercent / 100);
      debt.balanceCents += interest;
      totalInterestCents += interest;
    }

    let available = monthlyBudget;
    const sortedForMinimum = [...active].sort((a, b) => {
      if (strategy === 'snowball') return a.balanceCents - b.balanceCents || b.monthlyRatePercent - a.monthlyRatePercent;
      return b.monthlyRatePercent - a.monthlyRatePercent || a.balanceCents - b.balanceCents;
    });

    for (const debt of sortedForMinimum) {
      if (available <= 0) break;
      const payment = Math.min(debt.balanceCents, Math.max(debt.minPaymentCents, 0), available);
      debt.balanceCents -= payment;
      available -= payment;
      if (debt.balanceCents === 0 && !debt.payoffMonth) debt.payoffMonth = month;
    }

    // Se mínimos somam zero, o extra (ou qualquer sobra) ataca o alvo da estratégia.
    while (available > 0) {
      const target = state
        .filter((debt) => debt.balanceCents > 0)
        .sort((a, b) => strategy === 'snowball'
          ? a.balanceCents - b.balanceCents || b.monthlyRatePercent - a.monthlyRatePercent
          : b.monthlyRatePercent - a.monthlyRatePercent || a.balanceCents - b.balanceCents)[0];
      if (!target) break;
      const payment = Math.min(target.balanceCents, available);
      target.balanceCents -= payment;
      available -= payment;
      if (target.balanceCents === 0 && !target.payoffMonth) target.payoffMonth = month;
    }

    if (month === maxMonths) break;
  }

  return {
    months: maxMonths,
    debtFreeMonth: null,
    totalInterestCents,
    monthlyBudgetCents: monthlyBudget,
    strategy,
    payoff: Object.fromEntries(state.map((d) => [d.id, d.payoffMonth])),
    feasible: false,
  };
}

export function calculateSuggestedPrice({ costCents = 0, taxPercent = 0, channelFeePercent = 0, desiredMarginPercent = 0 } = {}) {
  const cost = Math.max(0, Number(costCents) || 0);
  const deductions = (Number(taxPercent) || 0) + (Number(channelFeePercent) || 0) + (Number(desiredMarginPercent) || 0);
  if (deductions >= 100) return { feasible: false, suggestedPriceCents: 0, deductionsPercent: deductions };
  const price = cost / (1 - deductions / 100);
  return {
    feasible: true,
    suggestedPriceCents: Math.ceil(price),
    taxCents: Math.round(price * (Number(taxPercent) || 0) / 100),
    feeCents: Math.round(price * (Number(channelFeePercent) || 0) / 100),
    marginCents: Math.round(price * (Number(desiredMarginPercent) || 0) / 100),
    deductionsPercent: deductions,
  };
}

export function monthlyCashflow(transactions = [], months = 6, todayValue = todayISO()) {
  const today = dateOnly(todayValue) || todayISO();
  const buckets = new Map();
  for (let offset = months - 1; offset >= 0; offset -= 1) {
    const base = parseDateOnly(today);
    base.setUTCMonth(base.getUTCMonth() - offset);
    const key = base.toISOString().slice(0, 7);
    buckets.set(key, { month: key, incomeCents: 0, expenseCents: 0, netCents: 0 });
  }
  for (const tx of transactions) {
    const key = dateOnly(tx.date).slice(0, 7);
    if (!buckets.has(key)) continue;
    const bucket = buckets.get(key);
    if (tx.kind === 'recebimento') bucket.incomeCents += Number(tx.amountCents) || 0;
    if (tx.kind === 'pagamento') bucket.expenseCents += Number(tx.amountCents) || 0;
  }
  for (const bucket of buckets.values()) bucket.netCents = bucket.incomeCents - bucket.expenseCents;
  return [...buckets.values()];
}

export function detectUtilityAnomalies(bills = []) {
  const byUtility = new Map();
  for (const bill of bills) {
    const utility = bill.data?.utility || bill.utility || 'Conta';
    if (!byUtility.has(utility)) byUtility.set(utility, []);
    byUtility.get(utility).push(bill);
  }
  const anomalies = [];
  for (const [utility, items] of byUtility.entries()) {
    const sorted = [...items].sort((a, b) => String(a.data?.billDate || a.billDate || '').localeCompare(String(b.data?.billDate || b.billDate || '')));
    for (let i = 1; i < sorted.length; i += 1) {
      const current = Number(sorted[i].data?.amountCents ?? sorted[i].amountCents) || 0;
      const previous = sorted.slice(Math.max(0, i - 3), i).map((item) => Number(item.data?.amountCents ?? item.amountCents) || 0).filter(Boolean);
      if (!current || !previous.length) continue;
      const sortedPrevious = [...previous].sort((a, b) => a - b);
      const median = sortedPrevious[Math.floor(sortedPrevious.length / 2)];
      if (!median) continue;
      const changePercent = ((current - median) / median) * 100;
      if (changePercent >= 30) {
        anomalies.push({
          utility,
          recordId: sorted[i].id,
          billDate: sorted[i].data?.billDate || sorted[i].billDate || '',
          amountCents: current,
          medianCents: median,
          changePercent: Number(changePercent.toFixed(1)),
        });
      }
    }
  }
  return anomalies.sort((a, b) => String(b.billDate || '').localeCompare(String(a.billDate || '')));
}

export function csvEscape(value) {
  const text = value === null || value === undefined ? '' : String(value);
  return `"${text.replaceAll('"', '""')}"`;
}
