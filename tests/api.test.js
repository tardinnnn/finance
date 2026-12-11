import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
    server.on('error', reject);
  });
}

async function waitForHealth(baseUrl) {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const response = await fetch(`${baseUrl}/api/health`);
      if (response.ok) return;
    } catch {
      // ligando...
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('Servidor de teste não respondeu.');
}

test('API completa: auth, workspace, pendências, rateio, recorrência e permissões', async () => {
  const port = await freePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hoje-test-'));
  const dataFile = path.join(tempDir, 'db.json');
  const child = spawn(process.execPath, ['server.js'], {
    cwd: root,
    env: { ...process.env, PORT: String(port), DATA_FILE: dataFile },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (chunk) => { output += chunk; });
  child.stderr.on('data', (chunk) => { output += chunk; });

  async function request(pathname, { method = 'GET', token = '', body } = {}) {
    const response = await fetch(`${baseUrl}${pathname}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const payload = await response.json().catch(() => ({}));
    return { status: response.status, payload };
  }

  try {
    await waitForHealth(baseUrl);

    const registered = await request('/api/auth/register', {
      method: 'POST',
      body: { name: 'Ana', email: 'ana@example.com', password: 'segredo1' },
    });
    assert.equal(registered.status, 201, output);
    const token = registered.payload.token;
    const userId = registered.payload.user.id;

    const workspaceRes = await request('/api/workspaces', {
      method: 'POST',
      token,
      body: { name: 'Casa & família', type: 'casa' },
    });
    assert.equal(workspaceRes.status, 201);
    const workspaceId = workspaceRes.payload.workspace.id;

    const overdue = await request(`/api/pendencies?workspaceId=${workspaceId}`, {
      method: 'POST',
      token,
      body: {
        title: 'Pagar luz',
        dueAt: '2026-12-10',
        direction: 'pagar',
        amountCents: 18490,
        responsibleUserId: userId,
        checklist: [{ text: 'Guardar comprovante', isDocument: true }],
      },
    });
    assert.equal(overdue.status, 201, JSON.stringify(overdue.payload));

    const split = await request(`/api/pendencies?workspaceId=${workspaceId}`, {
      method: 'POST',
      token,
      body: {
        title: 'Rachar mercado',
        dueAt: '2026-12-11',
        direction: 'ratear',
        amountCents: 24000,
        payerName: 'Ana',
        splitParticipants: [
          { name: 'Ana', shareCents: 12000, paidCents: 24000 },
          { name: 'Bruno', shareCents: 12000, paidCents: 0 },
        ],
      },
    });
    assert.equal(split.status, 201, JSON.stringify(split.payload));
    assert.deepEqual(split.payload.pendency.settlement, [{ from: 'Bruno', to: 'Ana', amountCents: 12000 }]);

    const recurring = await request(`/api/pendencies?workspaceId=${workspaceId}`, {
      method: 'POST',
      token,
      body: { title: 'Revisar pendências da casa', dueAt: '2026-12-11', recurrence: 'semanal' },
    });
    assert.equal(recurring.status, 201);
    const completeRecurring = await request(`/api/pendencies/${recurring.payload.pendency.id}/complete`, {
      method: 'POST',
      token,
      body: {},
    });
    assert.equal(completeRecurring.status, 200);
    assert.equal(completeRecurring.payload.pendency.status, 'concluida');
    assert.equal(completeRecurring.payload.next.dueAt, '2026-12-18');

    const payment = await request(`/api/pendencies/${overdue.payload.pendency.id}/transactions`, {
      method: 'POST',
      token,
      body: { kind: 'pagamento', amountCents: 18490, method: 'Pix', date: '2026-12-11', completePendency: true },
    });
    assert.equal(payment.status, 201, JSON.stringify(payment.payload));
    assert.equal(payment.payload.pendency.status, 'concluida');

    const summary = await request(`/api/summary?workspaceId=${workspaceId}&today=2026-12-11`, { token });
    assert.equal(summary.status, 200);
    assert.equal(summary.payload.summary.paidCents, 18490);
    assert.equal(summary.payload.summary.splitCount, 1);

    const bobRegistered = await request('/api/auth/register', {
      method: 'POST',
      body: { name: 'Bruno', email: 'bruno@example.com', password: 'segredo2' },
    });
    const bobToken = bobRegistered.payload.token;
    const forbidden = await request(`/api/pendencies?workspaceId=${workspaceId}`, { token: bobToken });
    assert.equal(forbidden.status, 403);

    const invited = await request(`/api/workspaces/${workspaceId}/members`, {
      method: 'POST',
      token,
      body: { name: 'Bruno', email: 'bruno@example.com', role: 'editor' },
    });
    assert.equal(invited.status, 200);
    const allowed = await request(`/api/pendencies?workspaceId=${workspaceId}`, { token: bobToken });
    assert.equal(allowed.status, 200);
    assert.ok(allowed.payload.pendencies.length >= 3);

    // Módulos completos: registros genéricos + ações específicas.
    const account = await request('/api/records', {
      method: 'POST', token,
      body: { workspaceId, kind: 'account', data: { name: 'Conta principal', balanceCents: 100000, type: 'Corrente' } },
    });
    assert.equal(account.status, 201, JSON.stringify(account.payload));

    const goal = await request('/api/records', {
      method: 'POST', token,
      body: { workspaceId, kind: 'goal', data: { title: 'Reserva de emergência', targetCents: 50000, currentCents: 0, monthlyCents: 10000 } },
    });
    assert.equal(goal.status, 201, JSON.stringify(goal.payload));
    const goalId = goal.payload.record.id;
    const contributed = await request(`/api/finance/goals/${goalId}/contribute`, {
      method: 'POST', token, body: { amountCents: 20000, direction: 'contribuicao' },
    });
    assert.equal(contributed.status, 200, JSON.stringify(contributed.payload));
    assert.equal(contributed.payload.goal.data.currentCents, 20000);

    const debt = await request('/api/records', {
      method: 'POST', token,
      body: { workspaceId, kind: 'debt', data: { name: 'Cartão', balanceCents: 100000, aprPercent: 1, minPaymentCents: 10000, status: 'ativa' } },
    });
    assert.equal(debt.status, 201, JSON.stringify(debt.payload));
    const debtPaid = await request(`/api/finance/debts/${debt.payload.record.id}/pay`, {
      method: 'POST', token, body: { amountCents: 30000 },
    });
    assert.equal(debtPaid.status, 200, JSON.stringify(debtPaid.payload));
    assert.equal(debtPaid.payload.debt.data.balanceCents, 70000);

    const debtSimulation = await request('/api/finance/simulate-debt', {
      method: 'POST', token, body: { workspaceId, extraCents: 20000, strategy: 'avalanche' },
    });
    assert.equal(debtSimulation.status, 200);
    assert.equal(debtSimulation.payload.result.feasible, true);

    const investmentSimulation = await request('/api/finance/simulate-investment', {
      method: 'POST', token,
      body: { amountCents: 1000000, months: 12, cdiPercentYear: 10, selicPercentYear: 10, ipcaPercentYear: 4.5, ipcaSpreadPercentYear: 6 },
    });
    assert.equal(investmentSimulation.status, 200);
    assert.equal(investmentSimulation.payload.simulation.products.lciLca.taxCents, 0);

    const pricing = await request('/api/business/pricing', {
      method: 'POST', token, body: { costCents: 8000, taxPercent: 6, channelFeePercent: 12, desiredMarginPercent: 35 },
    });
    assert.equal(pricing.status, 200);
    assert.equal(pricing.payload.pricing.suggestedPriceCents, 17022);

    const product = await request('/api/records', {
      method: 'POST', token,
      body: { workspaceId, kind: 'product', data: { name: 'Item teste', stockQty: 5, minQty: 2, costCents: 100, priceCents: 200 } },
    });
    assert.equal(product.status, 201, JSON.stringify(product.payload));
    const moved = await request('/api/business/stock-move', {
      method: 'POST', token, body: { workspaceId, productId: product.payload.record.id, delta: -2, reason: 'Teste' },
    });
    assert.equal(moved.status, 200, JSON.stringify(moved.payload));
    assert.equal(moved.payload.product.data.stockQty, 3);

    const client = await request('/api/records', {
      method: 'POST', token,
      body: { workspaceId, kind: 'client', data: { name: 'Cliente Teste', phone: '11999999999' } },
    });
    assert.equal(client.status, 201, JSON.stringify(client.payload));

    const imported = await request('/api/import-records', {
      method: 'POST', token,
      body: { workspaceId, kind: 'client', rows: [{ name: 'Cliente Importado', phone: '11988888888' }] },
    });
    assert.equal(imported.status, 201, JSON.stringify(imported.payload));
    assert.equal(imported.payload.created, 1);

    const opportunity = await request('/api/records', {
      method: 'POST', token,
      body: { workspaceId, kind: 'opportunity', data: { title: 'Venda teste', clientId: client.payload.record.id, stage: 'novo', valueCents: 100000, probability: 50, nextFollowUp: '2026-12-01' } },
    });
    assert.equal(opportunity.status, 201, JSON.stringify(opportunity.payload));

    const notifications = await request(`/api/notifications?workspaceId=${workspaceId}&today=2026-12-11`, { token });
    assert.equal(notifications.status, 200, JSON.stringify(notifications.payload));
    assert.ok(notifications.payload.notifications.length >= 1);
    assert.ok(notifications.payload.notifications.some((item) => item.title.includes('Follow-up')));

    const search = await request(`/api/search?workspaceId=${workspaceId}&q=Cliente`, { token });
    assert.equal(search.status, 200);
    assert.ok(search.payload.results.length >= 2);

    const financeDash = await request(`/api/finance/dashboard?workspaceId=${workspaceId}&today=2026-12-11`, { token });
    assert.equal(financeDash.status, 200, JSON.stringify(financeDash.payload));
    assert.equal(financeDash.payload.dashboard.goals.currentCents, 20000);
    assert.equal(financeDash.payload.dashboard.debts.totalBalanceCents, 70000);
    assert.equal(financeDash.payload.dashboard.accountsTotalCents, 100000);

    const businessDash = await request(`/api/business/dashboard?workspaceId=${workspaceId}&today=2026-12-11`, { token });
    assert.equal(businessDash.status, 200, JSON.stringify(businessDash.payload));
    assert.equal(businessDash.payload.dashboard.stockValueCents, 300);
    assert.equal(businessDash.payload.dashboard.opportunities.weightedCents, 50000);
  } finally {
    const exited = once(child, 'exit').catch(() => []);
    child.kill();
    await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 2000))]);
    fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

test('SQLite persiste dados ao reiniciar o servidor', async () => {
  const port = await freePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hoje-persist-'));
  const dataFile = path.join(tempDir, 'app.db');
  let child = null;

  const start = async () => {
    child = spawn(process.execPath, ['server.js'], {
      cwd: root,
      env: { ...process.env, PORT: String(port), DATA_FILE: dataFile },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    await waitForHealth(baseUrl);
  };
  const stop = async () => {
    if (!child) return;
    const exited = once(child, 'exit').catch(() => []);
    child.kill();
    await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 2000))]);
    child = null;
  };
  async function request(pathname, { method = 'GET', token = '', body } = {}) {
    const response = await fetch(`${baseUrl}${pathname}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return { status: response.status, payload: await response.json().catch(() => ({})) };
  }

  try {
    await start();
    const registered = await request('/api/auth/register', {
      method: 'POST',
      body: { name: 'Persistência', email: 'persist@example.com', password: 'segredo1' },
    });
    assert.equal(registered.status, 201);
    const token1 = registered.payload.token;
    const workspace = (await request('/api/workspaces', { method: 'POST', token: token1, body: { name: 'Casa persistente', type: 'casa' } })).payload.workspace;
    const record = await request('/api/records', {
      method: 'POST', token: token1,
      body: { workspaceId: workspace.id, kind: 'client', data: { name: 'Cliente persistente' } },
    });
    assert.equal(record.status, 201);
    const pendency = await request(`/api/pendencies?workspaceId=${workspace.id}`, {
      method: 'POST', token: token1,
      body: { title: 'Pendência persistente', dueAt: '2026-12-12', direction: 'pagar', amountCents: 1234 },
    });
    assert.equal(pendency.status, 201);

    await stop();
    await start();

    const logged = await request('/api/auth/login', {
      method: 'POST',
      body: { email: 'persist@example.com', password: 'segredo1' },
    });
    assert.equal(logged.status, 200, JSON.stringify(logged.payload));
    const token2 = logged.payload.token;
    const workspaces = await request('/api/workspaces', { token: token2 });
    assert.equal(workspaces.payload.workspaces.length, 1);
    const records = await request(`/api/records?workspaceId=${workspace.id}&kind=client`, { token: token2 });
    assert.equal(records.payload.records.length, 1);
    const pendencies = await request(`/api/pendencies?workspaceId=${workspace.id}`, { token: token2 });
    assert.equal(pendencies.payload.pendencies.length, 1);
    const transactions = await request(`/api/transactions?workspaceId=${workspace.id}`, { token: token2 });
    assert.equal(transactions.status, 200);
  } finally {
    await stop();
    fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
