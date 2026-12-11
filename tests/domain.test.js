import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addMonths,
  calculateSuggestedPrice,
  computeSettlement,
  detectUtilityAnomalies,
  monthlyCashflow,
  nextRecurrenceDate,
  simulateDebtPayoff,
  simulateInvestment,
  summarize,
} from '../lib/domain.js';

test('recurrence dates move correctly', () => {
  assert.equal(nextRecurrenceDate('2026-12-11', 'diaria'), '2026-12-12');
  assert.equal(nextRecurrenceDate('2026-12-11', 'semanal'), '2026-12-18');
  assert.equal(addMonths('2026-01-31', 1), '2026-02-28');
});

test('settlement minimizes transfers', () => {
  const transfers = computeSettlement([
    { name: 'Ana', shareCents: 8000, paidCents: 24000 },
    { name: 'Bruno', shareCents: 8000, paidCents: 0 },
    { name: 'Carla', shareCents: 8000, paidCents: 8000 },
  ]);
  assert.deepEqual(transfers, [{ from: 'Bruno', to: 'Ana', amountCents: 8000 }]);
});

test('investment simulation taxes CDB/Selic and exempts LCI', () => {
  const result = simulateInvestment({
    amountCents: 1000000,
    months: 12,
    cdiPercentYear: 10,
    selicPercentYear: 10,
    ipcaPercentYear: 4.5,
    ipcaSpreadPercentYear: 6,
  });
  assert.equal(result.taxPercent, 20);
  assert.equal(result.products.lciLca.taxCents, 0);
  assert.ok(result.products.cdbDiario.taxCents > 0);
  assert.ok(result.products.lciLca.netFinalCents > result.products.cdbDiario.netFinalCents);
  assert.match(result.products.tesouroSelic.guarantee, /Tesouro/);
});

test('debt payoff simulation reaches debt-free with extra payment', () => {
  const result = simulateDebtPayoff([
    { id: 'd1', name: 'Cartão', balanceCents: 100000, aprPercent: 1, minPaymentCents: 10000 },
  ], { extraCents: 20000, strategy: 'avalanche' });
  assert.equal(result.feasible, true);
  assert.ok(result.months >= 3 && result.months <= 5);
  assert.ok(result.totalInterestCents > 0);
});

test('pricing calculator grosses up cost by deductions', () => {
  const pricing = calculateSuggestedPrice({ costCents: 8000, taxPercent: 6, channelFeePercent: 12, desiredMarginPercent: 35 });
  assert.equal(pricing.feasible, true);
  assert.equal(pricing.suggestedPriceCents, 17022);
  assert.equal(calculateSuggestedPrice({ costCents: 8000, taxPercent: 80, channelFeePercent: 30 }).feasible, false);
});

test('cashflow and utility anomalies are computed from history', () => {
  assert.deepEqual(monthlyCashflow([
    { kind: 'recebimento', amountCents: 1000, date: '2026-12-01' },
    { kind: 'pagamento', amountCents: 300, date: '2026-12-02' },
  ], 1, '2026-12-11'), [{ month: '2026-12', incomeCents: 1000, expenseCents: 300, netCents: 700 }]);

  const anomalies = detectUtilityAnomalies([
    { id: 'b1', data: { utility: 'Energia', amountCents: 10000, billDate: '2026-09-01' } },
    { id: 'b2', data: { utility: 'Energia', amountCents: 11000, billDate: '2026-10-01' } },
    { id: 'b3', data: { utility: 'Energia', amountCents: 15000, billDate: '2026-11-01' } },
  ]);
  assert.equal(anomalies.length, 1);
  assert.equal(anomalies[0].recordId, 'b3');
});

test('summary separates overdue, due today and waiting', () => {
  const summary = summarize({
    pendencies: [
      { status: 'nova', dueAt: '2026-12-10', direction: 'pagar', amountCents: 1000 },
      { status: 'aguardando', dueAt: '2026-12-11', direction: 'receber', amountCents: 2000, waitingSince: '2026-12-07T10:00:00.000Z' },
      { status: 'concluida', dueAt: '2026-12-01', direction: 'pagar', amountCents: 5000 },
    ],
    transactions: [{ kind: 'recebimento', amountCents: 2500 }],
  }, '2026-12-11');

  assert.equal(summary.overdueCount, 1);
  assert.equal(summary.payableOverdueCents, 1000);
  assert.equal(summary.dueTodayCount, 1);
  assert.equal(summary.longWaitingCount, 1);
  assert.equal(summary.receivedCents, 2500);
});
