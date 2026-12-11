import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { analyzeReceipt, extractReceipt, normalizeExtraction } from '../lib/receipts.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TODAY = '2026-12-11';
const ACCESS_KEY = '35261212345678000195550010000012341000012345';

test('normalizeExtraction sanitiza valores, data, chave, categoria e itens', () => {
  const result = normalizeExtraction({
    isReceipt: true,
    documentType: 'nfce',
    merchant: '  Mercado   Exemplo ',
    cnpj: '12.345.678/0001-90',
    date: '2026-02-31',
    totalCents: '12345',
    discountCents: -50,
    paymentMethod: 'pix',
    category: 'Categoria inventada',
    accessKey: ACCESS_KEY,
    items: [
      { name: 'Arroz', quantity: 2, unitCents: 1000, totalCents: 2000 },
      { name: '   ', quantity: 1, unitCents: 100, totalCents: 100 },
    ],
    confidence: 'média',
  }, TODAY);

  assert.equal(result.merchant, 'Mercado Exemplo');
  assert.equal(result.cnpj, '12345678000190');
  assert.equal(result.date, TODAY);
  assert.equal(result.totalCents, 12345);
  assert.equal(result.discountCents, 0);
  assert.equal(result.paymentMethod, 'Pix');
  assert.equal(result.category, 'Outros');
  assert.equal(result.accessKey, ACCESS_KEY);
  assert.equal(result.accessKey.length, 44);
  assert.deepEqual(result.items.map((item) => item.name), ['Arroz']);
  assert.equal(result.confidence, 'media');

  assert.equal(normalizeExtraction({ accessKey: '123' }, TODAY).accessKey, '');
});

test('analyzeReceipt detecta duplicado, itens divergentes e orçamento estourado', () => {
  const extraction = normalizeExtraction({
    isReceipt: true,
    documentType: 'nfce',
    merchant: 'Mercado Exemplo',
    date: '2026-12-11',
    totalCents: 9000,
    discountCents: 0,
    category: 'Mercado',
    accessKey: ACCESS_KEY,
    items: [{ name: 'Arroz', quantity: 1, unitCents: 1000, totalCents: 1000 }],
    confidence: 'alta',
  }, TODAY);

  const insights = analyzeReceipt(extraction, {
    today: TODAY,
    transactions: [
      {
        title: 'Mercado Exemplo',
        kind: 'pagamento',
        amountCents: 1500,
        date: '2026-12-05',
        category: 'Mercado',
        receipt: { merchant: 'Mercado Exemplo', accessKey: ACCESS_KEY },
      },
    ],
    budgets: [{ month: '2026-12', category: 'Mercado', limitCents: 10000 }],
  });

  assert.ok(insights.some((item) => item.title.includes('duplicado')));
  assert.ok(insights.some((item) => item.title.includes('Itens não batem')));
  assert.ok(insights.some((item) => item.tone === 'red' && item.title.includes('estourado')));
});

test('extractReceipt envia imagem para a Anthropic e lê o tool_use', async () => {
  let captured = null;
  const fakeFetch = async (url, options) => {
    captured = { url, options, body: JSON.parse(options.body) };
    return {
      ok: true,
      json: async () => ({
        content: [{
          type: 'tool_use',
          name: 'registrar_recibo',
          input: {
            isReceipt: true,
            documentType: 'cupom_fiscal',
            merchant: 'Padaria Exemplo',
            date: '2026-12-11',
            totalCents: 2590,
            discountCents: 0,
            paymentMethod: 'Pix',
            category: 'Restaurante',
            items: [{ name: 'Pão', quantity: 1, unitCents: 2590, totalCents: 2590 }],
            confidence: 'alta',
          },
        }],
      }),
    };
  };

  const extraction = await extractReceipt({
    dataUrl: 'data:image/png;base64,iVBORw0KGgo=',
    today: TODAY,
    env: { ANTHROPIC_API_KEY: 'test-key' },
    fetchImpl: fakeFetch,
  });

  assert.equal(captured.url, 'https://api.anthropic.com/v1/messages');
  assert.equal(captured.options.headers['x-api-key'], 'test-key');
  assert.equal(captured.options.headers['anthropic-version'], '2023-06-01');
  assert.equal(captured.body.model, 'claude-sonnet-5-5');
  assert.deepEqual(captured.body.tool_choice, { type: 'tool', name: 'registrar_recibo' });
  const imageBlock = captured.body.messages[0].content.find((item) => item.type === 'image');
  assert.ok(imageBlock);
  assert.equal(imageBlock.source.media_type, 'image/png');
  assert.equal(extraction.merchant, 'Padaria Exemplo');
  assert.equal(extraction.totalCents, 2590);
});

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
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('Servidor de teste não respondeu.');
}

test('API de recibos sem chave: scan, salvar, listar, documentos e arquivo', async () => {
  const port = await freePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hoje-receipt-test-'));
  const dataFile = path.join(tempDir, 'app.db');
  const pngDataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=';
  const child = spawn(process.execPath, ['server.js'], {
    cwd: root,
    env: { ...process.env, PORT: String(port), DATA_FILE: dataFile, ANTHROPIC_API_KEY: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  async function request(pathname, { method = 'GET', token = '', body, raw = false } = {}) {
    const response = await fetch(`${baseUrl}${pathname}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    if (raw) return response;
    return { status: response.status, payload: await response.json().catch(() => ({})) };
  }

  try {
    await waitForHealth(baseUrl);
    const registered = await request('/api/auth/register', {
      method: 'POST',
      body: { name: 'Teste Recibo', email: 'recibo@example.com', password: 'segredo1' },
    });
    assert.equal(registered.status, 201, JSON.stringify(registered.payload));
    const token = registered.payload.token;

    const workspaceRes = await request('/api/workspaces', {
      method: 'POST', token, body: { name: 'Casa recibo', type: 'casa' },
    });
    assert.equal(workspaceRes.status, 201);
    const workspaceId = workspaceRes.payload.workspace.id;

    const status = await request('/api/receipts/status', { token });
    assert.equal(status.status, 200);
    assert.equal(status.payload.aiConfigured, false);

    const scan = await request('/api/receipts/scan', {
      method: 'POST', token, body: { workspaceId, dataUrl: pngDataUrl, today: TODAY },
    });
    assert.equal(scan.status, 200, JSON.stringify(scan.payload));
    assert.equal(scan.payload.aiConfigured, false);
    assert.equal(scan.payload.extraction, null);
    assert.deepEqual(scan.payload.insights, []);

    const saved = await request('/api/receipts', {
      method: 'POST', token,
      body: {
        workspaceId,
        merchant: 'Mercado Exemplo',
        amountCents: 2590,
        date: TODAY,
        category: 'Mercado',
        method: 'Pix',
        dataUrl: pngDataUrl,
        fileName: 'recibo.png',
        fileType: 'image/png',
        readByAi: false,
        items: [{ name: 'Arroz', quantity: 1, unitCents: 2590, totalCents: 2590 }],
      },
    });
    assert.equal(saved.status, 201, JSON.stringify(saved.payload));
    const savedTx = saved.payload.transaction;
    assert.equal(savedTx.hasReceipt, true);
    assert.equal(savedTx.receipt.dataUrl, undefined);
    assert.equal(savedTx.receipt.items.length, 1);
    assert.equal(savedTx.receipt.items[0].name, 'Arroz');

    const listed = await request(`/api/transactions?workspaceId=${workspaceId}`, { token });
    assert.equal(listed.status, 200);
    const listedTx = listed.payload.transactions.find((item) => item.id === savedTx.id);
    assert.ok(listedTx);
    assert.equal(listedTx.hasReceipt, true);
    assert.equal(listedTx.receipt.items[0].name, 'Arroz');

    const documents = await request(`/api/documents?workspaceId=${workspaceId}`, { token });
    assert.equal(documents.status, 200);
    const doc = documents.payload.documents.find((item) => item.href === `/api/transactions/${savedTx.id}/receipt`);
    assert.ok(doc, JSON.stringify(documents.payload));
    assert.match(doc.pendencyTitle, /Recibo/);

    const fileResponse = await request(`/api/transactions/${savedTx.id}/receipt`, { token, raw: true });
    assert.equal(fileResponse.status, 200);
    assert.match(fileResponse.headers.get('content-type') || '', /image\/png/);
    const bytes = Buffer.from(await fileResponse.arrayBuffer());
    assert.ok(bytes.length > 0);
  } finally {
    const exited = once(child, 'exit').catch(() => []);
    child.kill();
    await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 2000))]);
    fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
