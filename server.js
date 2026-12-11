import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DIRECTIONS,
  RECURRENCES,
  STATUSES,
  addDays,
  calculateSuggestedPrice,
  computeSettlement,
  csvEscape,
  dateOnly,
  daysBetween,
  detectUtilityAnomalies,
  isActiveStatus,
  monthlyCashflow,
  nextRecurrenceDate,
  simulateDebtPayoff,
  simulateInvestment,
  summarize,
  todayISO,
  validateSplit,
} from './lib/domain.js';
import { analyzeReceipt, extractReceipt, receiptAiConfigured } from './lib/receipts.js';
import { Store } from './lib/store.js';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

function loadDotEnv(filePath) {
  if (!fs.existsSync(filePath)) return;
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (key && !(key in process.env)) process.env[key] = value;
  }
}
loadDotEnv(path.join(rootDir, '.env'));
const publicDir = path.join(rootDir, 'public');
const configuredDataFile = process.env.DATABASE_FILE || process.env.DATA_FILE || '';
const resolveDataPath = (value) => path.isAbsolute(value) ? value : path.resolve(rootDir, value);
const legacyJsonFile = configuredDataFile && /\.json$/i.test(configuredDataFile)
  ? resolveDataPath(configuredDataFile)
  : path.join(rootDir, 'data', 'db.json');
const dataFile = configuredDataFile && !/\.json$/i.test(configuredDataFile)
  ? resolveDataPath(configuredDataFile)
  : legacyJsonFile.replace(/\.json$/i, '.db');
const store = new Store(dataFile, legacyJsonFile);
const port = Number(process.env.PORT || 3000);
const MAX_BODY_BYTES = 15 * 1024 * 1024;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function fail(status, message) {
  throw new HttpError(status, message);
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
  });
  res.end(body);
}

function sendError(res, error) {
  if (error instanceof HttpError) {
    sendJson(res, error.status, { error: error.message });
    return;
  }
  console.error(error);
  sendJson(res, 500, { error: 'Erro interno. Tente novamente.' });
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) fail(413, 'Payload grande demais. Anexe arquivos de até 4 MB.');
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    fail(400, 'JSON inválido.');
  }
}

function cleanText(value, max = 300) {
  return String(value ?? '').trim().slice(0, max);
}

function cleanMoney(value) {
  const number = Math.trunc(Number(value) || 0);
  if (number < 0) fail(400, 'Valor não pode ser negativo.');
  return number;
}

function publicUser(user) {
  return { id: user.id, name: user.name, email: user.email, createdAt: user.createdAt };
}

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return { salt, hash };
}

function verifyPassword(password, user) {
  const candidate = crypto.scryptSync(String(password), user.passwordSalt, 64);
  const stored = Buffer.from(user.passwordHash, 'hex');
  return candidate.length === stored.length && crypto.timingSafeEqual(candidate, stored);
}

function tokenHash(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function createSession(user) {
  const token = crypto.randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + 1000 * 60 * 60 * 24 * 30).toISOString();
  store.db.sessions.push({
    id: store.id(),
    userId: user.id,
    tokenHash: tokenHash(token),
    createdAt: store.now(),
    expiresAt,
  });
  store.save();
  return { token, expiresAt };
}

function authUser(req) {
  const header = req.headers.authorization || '';
  const bearer = header.startsWith('Bearer ') ? header.slice(7) : '';
  const cookie = (req.headers.cookie || '')
    .split(';')
    .map((item) => item.trim())
    .find((item) => item.startsWith('hoje_token='));
  const token = bearer || (cookie ? decodeURIComponent(cookie.slice('hoje_token='.length)) : '');
  if (!token) return null;
  const session = store.db.sessions.find((item) => item.tokenHash === tokenHash(token));
  if (!session || new Date(session.expiresAt).getTime() < Date.now()) return null;
  return store.db.users.find((user) => user.id === session.userId) || null;
}

function requireAuth(req) {
  const user = authUser(req);
  if (!user) fail(401, 'Entre para continuar.');
  return user;
}

function claimPendingMemberships(user) {
  let changed = false;
  for (const workspace of store.db.workspaces) {
    for (const member of workspace.members) {
      if (!member.userId && member.email.toLowerCase() === user.email.toLowerCase()) {
        member.userId = user.id;
        member.name = member.name || user.name;
        changed = true;
      }
    }
    const seen = new Set();
    workspace.members = workspace.members.filter((member) => {
      const key = member.userId || member.email.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }
  if (changed) store.save();
}

function memberOf(workspace, userId) {
  return workspace.members.find((member) => member.userId === userId) || null;
}

function getWorkspace(workspaceId, user, { writable = false } = {}) {
  const workspace = store.db.workspaces.find((item) => item.id === workspaceId);
  if (!workspace) fail(404, 'Espaço não encontrado.');
  const member = memberOf(workspace, user.id);
  if (!member) fail(403, 'Você não participa deste espaço.');
  if (writable && member.role === 'viewer') fail(403, 'Seu acesso é somente leitura neste espaço.');
  return { workspace, member };
}

function logActivity({ workspaceId, pendencyId = null, user, action, details = '' }) {
  store.activity({ workspaceId, pendencyId, userId: user.id, userName: user.name, action, details });
}

function normalizeChecklist(value) {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item) => item && cleanText(item.text, 220))
    .map((item) => ({
      id: item.id || store.id(),
      text: cleanText(item.text, 220),
      done: Boolean(item.done),
      isDocument: Boolean(item.isDocument),
    }));
}

function normalizeParticipants(value) {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item) => item && cleanText(item.name, 120))
    .map((item) => ({
      name: cleanText(item.name, 120),
      shareCents: cleanMoney(item.shareCents),
      paidCents: cleanMoney(item.paidCents),
    }));
}

function publicPendency(pendency) {
  const attachments = (pendency.attachments || []).map(({ dataUrl, ...item }) => item);
  return {
    ...pendency,
    attachments,
    settlement: pendency.direction === 'ratear' ? computeSettlement(pendency.splitParticipants || []) : [],
  };
}

function resolveResponsible(workspace, body) {
  const userId = body.responsibleUserId || '';
  const member = userId ? memberOf(workspace, userId) : null;
  if (member) {
    return {
      responsibleUserId: member.userId,
      responsibleName: member.name,
      responsibleEmail: member.email,
    };
  }
  return {
    responsibleUserId: '',
    responsibleName: cleanText(body.responsibleName, 120),
    responsibleEmail: '',
  };
}

function validateStatus(status) {
  if (!STATUSES.includes(status)) fail(400, 'Status inválido.');
  return status;
}

function validateDirection(direction) {
  const value = direction || 'nenhum';
  if (!DIRECTIONS.includes(value)) fail(400, 'Tipo financeiro inválido.');
  return value;
}

function validateRecurrence(recurrence) {
  const value = recurrence || 'nenhuma';
  if (!RECURRENCES.includes(value)) fail(400, 'Recorrência inválida.');
  return value;
}

function applyStatus(pendency, nextStatus) {
  const previous = pendency.status;
  pendency.status = validateStatus(nextStatus);
  if (pendency.status === 'aguardando' && previous !== 'aguardando') {
    pendency.waitingSince = store.now();
  }
  if (pendency.status !== 'aguardando') pendency.waitingSince = null;
  if (pendency.status === 'concluida' && previous !== 'concluida') {
    pendency.completedAt = store.now();
  }
  if (pendency.status !== 'concluida') pendency.completedAt = null;
}

function makeNextForRecurrence(completed, user) {
  if (!['diaria', 'semanal', 'mensal'].includes(completed.recurrence) || !completed.dueAt) return null;
  const next = {
    ...structuredClone(completed),
    id: store.id(),
    status: 'agendada',
    dueAt: nextRecurrenceDate(completed.dueAt, completed.recurrence),
    waitingSince: null,
    completedAt: null,
    createdBy: user.id,
    createdByName: user.name,
    createdAt: store.now(),
    updatedAt: store.now(),
    sourcePendencyId: completed.id,
    attachments: [],
    checklist: (completed.checklist || []).map((item) => ({ ...item, id: store.id(), done: false })),
    splitParticipants: (completed.splitParticipants || []).map((item) => ({ ...item, paidCents: 0 })),
  };
  store.db.pendencies.unshift(next);
  logActivity({
    workspaceId: next.workspaceId,
    pendencyId: next.id,
    user,
    action: 'recorrencia_criada',
    details: `Nova ocorrência criada para ${next.dueAt}.`,
  });
  return next;
}

function completePendency(pendency, user) {
  if (pendency.status === 'concluida') fail(409, 'Esta pendência já foi concluída.');
  applyStatus(pendency, 'concluida');
  pendency.updatedAt = store.now();
  const next = makeNextForRecurrence(pendency, user);
  logActivity({
    workspaceId: pendency.workspaceId,
    pendencyId: pendency.id,
    user,
    action: 'concluida',
    details: next ? `Concluída. Próxima ocorrência em ${next.dueAt}.` : 'Pendência concluída.',
  });
  return next;
}

function makePendency(workspace, user, body, { createdViaImport = false } = {}) {
  const title = cleanText(body.title, 220);
  if (!title) fail(400, 'Dê um título curto para a pendência.');
  const now = store.now();
  const responsible = resolveResponsible(workspace, body);
  const direction = validateDirection(body.direction);
  const participants = normalizeParticipants(body.splitParticipants);
  const amountCents = cleanMoney(body.amountCents);
  const payerName = cleanText(body.payerName, 120);
  if (direction === 'ratear' && payerName && amountCents && participants.every((item) => item.paidCents === 0)) {
    const payer = participants.find((item) => item.name === payerName);
    if (payer) payer.paidCents = amountCents;
  }
  if (direction === 'ratear') {
    const splitError = validateSplit(amountCents, participants);
    if (splitError) fail(400, splitError);
  }
  const pendency = {
    id: store.id(),
    workspaceId: workspace.id,
    title,
    notes: cleanText(body.notes, 2000),
    category: cleanText(body.category, 80) || 'Geral',
    template: cleanText(body.template, 80) || '',
    status: validateStatus(body.status || 'nova'),
    ...responsible,
    waitingFor: cleanText(body.waitingFor, 160),
    waitingPhone: cleanText(body.waitingPhone, 40),
    dueAt: dateOnly(body.dueAt),
    recurrence: validateRecurrence(body.recurrence),
    amountCents,
    direction,
    payerName: cleanText(body.payerName, 120),
    splitParticipants: direction === 'ratear' ? participants : [],
    checklist: normalizeChecklist(body.checklist),
    attachments: [],
    createdBy: user.id,
    createdByName: user.name,
    createdAt: now,
    updatedAt: now,
    waitingSince: null,
    completedAt: null,
    sourcePendencyId: '',
  };
  applyStatus(pendency, pendency.status);
  store.db.pendencies.unshift(pendency);
  logActivity({
    workspaceId: workspace.id,
    pendencyId: pendency.id,
    user,
    action: createdViaImport ? 'importada' : 'criada',
    details: title,
  });
  return pendency;
}

function patchPendency(pendency, workspace, user, body) {
  const touchesMoney = ['amountCents', 'direction', 'splitParticipants', 'payerName'].some((key) => key in body);
  if ('title' in body) {
    const title = cleanText(body.title, 220);
    if (!title) fail(400, 'Dê um título curto para a pendência.');
    pendency.title = title;
  }
  if ('notes' in body) pendency.notes = cleanText(body.notes, 2000);
  if ('category' in body) pendency.category = cleanText(body.category, 80) || 'Geral';
  if ('responsibleUserId' in body || 'responsibleName' in body) Object.assign(pendency, resolveResponsible(workspace, body));
  if ('waitingFor' in body) pendency.waitingFor = cleanText(body.waitingFor, 160);
  if ('waitingPhone' in body) pendency.waitingPhone = cleanText(body.waitingPhone, 40);
  if ('dueAt' in body) pendency.dueAt = dateOnly(body.dueAt);
  if ('recurrence' in body) pendency.recurrence = validateRecurrence(body.recurrence);
  if ('checklist' in body) pendency.checklist = normalizeChecklist(body.checklist);
  if ('amountCents' in body) pendency.amountCents = cleanMoney(body.amountCents);
  if ('direction' in body) pendency.direction = validateDirection(body.direction);
  if ('payerName' in body) pendency.payerName = cleanText(body.payerName, 120);
  if ('splitParticipants' in body) pendency.splitParticipants = normalizeParticipants(body.splitParticipants);
  if (pendency.direction === 'ratear') {
    const splitError = validateSplit(pendency.amountCents, pendency.splitParticipants || []);
    if (splitError) fail(400, splitError);
  } else if (!touchesMoney) {
    pendency.splitParticipants = [];
  }
  if ('status' in body) {
    if (body.status === 'concluida') return completePendency(pendency, user);
    applyStatus(pendency, body.status);
  }
  pendency.updatedAt = store.now();
  logActivity({
    workspaceId: pendency.workspaceId,
    pendencyId: pendency.id,
    user,
    action: 'atualizada',
    details: pendency.title,
  });
  return null;
}

function publicTransaction(tx) {
  if (!tx) return tx;
  const { receipt, ...rest } = tx;
  const publicReceipt = receipt ? { ...receipt } : undefined;
  if (publicReceipt) delete publicReceipt.dataUrl;
  return {
    ...rest,
    ...(publicReceipt ? { receipt: publicReceipt } : {}),
    hasReceipt: Boolean(receipt?.dataUrl || receipt?.name || receipt?.merchant || receipt?.fileName),
  };
}

function makeTransaction(workspace, user, pendency, body) {
  const kind = body.kind || 'pagamento';
  if (!['pagamento', 'recebimento'].includes(kind)) fail(400, 'Tipo de lançamento inválido.');
  const amountCents = cleanMoney(body.amountCents);
  if (!amountCents) fail(400, 'Informe um valor maior que zero.');
  const transaction = {
    id: store.id(),
    workspaceId: workspace.id,
    pendencyId: pendency?.id || body.pendencyId || null,
    title: cleanText(body.title || pendency?.title, 220) || 'Lançamento',
    kind,
    amountCents,
    method: cleanText(body.method, 80) || 'Pix',
    date: dateOnly(body.date) || todayISO(),
    paidByName: cleanText(body.paidByName, 120) || user.name,
    category: cleanText(body.category || pendency?.category || '', 120),
    accountId: cleanText(body.accountId, 120),
    notes: cleanText(body.notes, 500),
    createdBy: user.id,
    createdByName: user.name,
    createdAt: store.now(),
  };
  store.db.transactions.unshift(transaction);
  logActivity({
    workspaceId: workspace.id,
    pendencyId: transaction.pendencyId,
    user,
    action: kind === 'pagamento' ? 'pagamento_registrado' : 'recebimento_registrado',
    details: `${transaction.title} — ${transaction.method}`,
  });
  return transaction;
}

function seedWorkspace(workspace, user, todayValue) {
  const today = dateOnly(todayValue) || todayISO();
  const at = (days) => addDays(today, days);
  const base = [
    {
      title: 'Pagar conta de luz',
      category: 'Casa',
      direction: 'pagar',
      amountCents: 18490,
      dueAt: at(-1),
      responsibleUserId: user.id,
      checklist: [{ text: 'Conferir valor da fatura', done: false }, { text: 'Guardar comprovante', done: false, isDocument: true }],
      notes: 'Variação acima da média do mês anterior. Guardar fatura para contestação se necessário.',
    },
    {
      title: 'Aguardando reembolso do rateio',
      category: 'Compartilhado',
      direction: 'receber',
      amountCents: 32000,
      dueAt: at(-2),
      status: 'aguardando',
      waitingFor: 'Família',
      responsibleUserId: user.id,
    },
    {
      title: 'Pedir comprovante de endereço ao contador',
      category: 'Documentos',
      direction: 'nenhum',
      dueAt: at(0),
      status: 'aguardando',
      waitingFor: 'Contador',
      checklist: [
        { text: 'Comprovante de endereço', done: false, isDocument: true },
        { text: 'Extratos do mês', done: true, isDocument: true },
      ],
    },
    {
      title: 'Rachar churrasco em família',
      category: 'Compartilhado',
      direction: 'ratear',
      amountCents: 24000,
      payerName: user.name,
      dueAt: at(1),
      splitParticipants: [
        { name: user.name, shareCents: 8000, paidCents: 24000 },
        { name: 'Ana', shareCents: 8000, paidCents: 0 },
        { name: 'Carlos', shareCents: 8000, paidCents: 0 },
      ],
    },
    {
      title: 'Comprar itens da semana',
      category: 'Casa',
      direction: 'pagar',
      amountCents: 26000,
      dueAt: at(0),
      checklist: [{ text: 'Arroz e feijão', done: true }, { text: 'Frutas', done: false }, { text: 'Produtos de limpeza', done: false }],
    },
  ];

  if (workspace.type === 'negocio') {
    base.push(
      {
        title: 'Cobrar cliente pelo serviço entregue',
        category: 'Negócio',
        direction: 'receber',
        amountCents: 85000,
        dueAt: at(-3),
        status: 'aguardando',
        waitingFor: 'Cliente — serviço',
        responsibleUserId: user.id,
        notes: 'Enviar lembrete educado com chave Pix.',
      },
      {
        title: 'Follow-up de orçamento enviado',
        category: 'Vendas',
        direction: 'receber',
        amountCents: 140000,
        dueAt: at(0),
        status: 'aguardando',
        waitingFor: 'Cliente — orçamento',
        responsibleUserId: user.id,
      },
      {
        title: 'Repor item com estoque mínimo',
        category: 'Estoque',
        direction: 'pagar',
        amountCents: 42000,
        dueAt: at(3),
        responsibleUserId: user.id,
      },
    );
  }

  const created = base.map((item) => makePendency(workspace, user, { recurrence: 'nenhuma', template: 'exemplo', ...item }));
  store.save();
  return created;
}

const RECORD_KINDS = new Set([
  'account', 'budget', 'goal', 'debt', 'card', 'subscription', 'wishlist', 'utility_bill',
  'shopping_item', 'pantry_item', 'maintenance', 'pet', 'pet_care', 'household_task', 'document',
  'client', 'supplier', 'opportunity', 'quote', 'product', 'order', 'employee', 'shift', 'time_entry', 'epi_item',
  'event', 'guest', 'itinerary_item', 'study_subject', 'study_session', 'book', 'workout_session', 'body_measure',
  'habit', 'habit_entry', 'decision', 'decision_option', 'investment_simulation', 'stock_movement',
]);

const RECORD_REQUIRED_FIELDS = {
  account: ['name'],
  goal: ['title'],
  debt: ['name'],
  client: ['name'],
  supplier: ['name'],
  product: ['name'],
  pet: ['name'],
  document: ['title'],
  event: ['title'],
  decision: ['title'],
  study_subject: ['name'],
  habit: ['name'],
};

function moneyStringToCents(value) {
  if (typeof value === 'number') return Math.round(Number(value) * 100);
  const raw = String(value ?? '').replace(/[R$\s]/g, '');
  if (!raw) return 0;
  const normalized = raw.includes(',') ? raw.replaceAll('.', '').replace(',', '.') : raw;
  const number = Number(normalized);
  return Number.isFinite(number) ? Math.round(number * 100) : 0;
}

function parseLooseCents(value) {
  if (typeof value === 'string' && /^-?\d+([.,]\d+)?$/.test(value.trim()) && value.includes(',')) return moneyStringToCents(value);
  return Math.trunc(Number(value) || 0);
}

function sanitizeRecordData(kind, data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) fail(400, 'Dados do registro inválidos.');
  const output = {};
  for (const [key, value] of Object.entries(data)) {
    if (key === 'id' || key === 'workspaceId') continue;
    if (key.endsWith('Cents')) output[key] = parseLooseCents(value);
    else if (value === null || value === undefined) output[key] = '';
    else if (typeof value === 'number' || typeof value === 'boolean') output[key] = value;
    else if (typeof value === 'string') {
      if (key === 'fileDataUrl' && value.length > 6 * 1024 * 1024) fail(413, 'Arquivo do registro maior que 4 MB.');
      output[key] = value.trim().slice(0, key === 'itemsText' || key === 'notes' ? 8000 : 1000);
    } else if (Array.isArray(value) || (value && typeof value === 'object')) {
      output[key] = value;
    }
  }
  for (const field of RECORD_REQUIRED_FIELDS[kind] || []) {
    if (!String(output[field] || '').trim()) fail(400, `Informe ${field === 'name' ? 'o nome' : 'o título'} do registro.`);
  }
  if (kind === 'goal' && !(output.targetCents > 0)) fail(400, 'Meta precisa de valor objetivo maior que zero.');
  return output;
}

function recordTitle(kind, data) {
  return cleanText(data.title || data.name || data.label || data.code || kind, 220);
}

function findRecord(recordId, workspaceId, kind = '') {
  const record = (store.db.records || []).find((item) => item.id === recordId && item.workspaceId === workspaceId && (!kind || item.kind === kind));
  return record || null;
}

function applyStockDelta(workspace, user, product, delta, reason = '') {
  const change = Math.trunc(Number(delta) || 0);
  if (!change) fail(400, 'Informe uma quantidade diferente de zero.');
  const current = Number(product.data.stockQty) || 0;
  const next = current + change;
  if (next < 0) fail(400, `Estoque insuficiente para ${recordTitle(product.kind, product.data)}.`);
  product.data.stockQty = next;
  product.updatedAt = store.now();
  const movement = {
    id: store.id(),
    workspaceId: workspace.id,
    kind: 'stock_movement',
    title: `${change > 0 ? 'Entrada' : 'Saída'} — ${recordTitle(product.kind, product.data)}`,
    data: {
      productId: product.id,
      productName: recordTitle(product.kind, product.data),
      quantity: change,
      delta: change,
      stockAfter: next,
      reason: cleanText(reason, 500),
      date: todayISO(),
    },
    createdBy: user.id,
    createdByName: user.name,
    createdAt: store.now(),
    updatedAt: store.now(),
  };
  store.db.records.unshift(movement);
  logActivity({ workspaceId: workspace.id, user, action: 'estoque_movimentado', details: movement.title });
  return movement;
}

function maybeCreateUtilityPendency(workspace, user, record) {
  const bills = (store.db.records || []).filter((item) => item.workspaceId === workspace.id && item.kind === 'utility_bill');
  const anomaly = detectUtilityAnomalies(bills).find((item) => item.recordId === record.id);
  if (!anomaly) return null;
  const title = `Conferir conta de ${String(anomaly.utility).toLowerCase()} fora do padrão`;
  const exists = store.db.pendencies.some((item) => item.workspaceId === workspace.id && item.title === title && item.dueAt === addDays(anomaly.billDate || todayISO(), 2));
  if (exists) return null;
  return makePendency(workspace, user, {
    title,
    category: 'Contas',
    direction: 'pagar',
    amountCents: anomaly.amountCents,
    dueAt: addDays(anomaly.billDate || todayISO(), 2),
    responsibleUserId: user.id,
    notes: `Valor ${formatLooseMoney(anomaly.amountCents)} ficou ${anomaly.changePercent}% acima da mediana recente (${formatLooseMoney(anomaly.medianCents)}).`,
    checklist: [
      { text: 'Conferir fatura e leitura', done: false },
      { text: 'Guardar fatura', done: false, isDocument: true },
      { text: 'Anotar protocolo de contestação', done: false },
    ],
  });
}

function formatLooseMoney(cents) {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format((Number(cents) || 0) / 100);
}

function createRecord(workspace, user, kind, rawData) {
  if (!RECORD_KINDS.has(kind)) fail(400, 'Tipo de registro inválido.');
  store.db.records ||= [];
  const data = sanitizeRecordData(kind, rawData || {});

  let orderProduct = null;
  let orderQty = 0;
  if (kind === 'order') {
    orderQty = Math.max(1, Math.trunc(Number(data.quantity) || 1));
    data.quantity = orderQty;
    if (data.productId) {
      orderProduct = findRecord(data.productId, workspace.id, 'product');
      if (!orderProduct) fail(400, 'Produto do pedido não encontrado.');
      if ((Number(orderProduct.data.stockQty) || 0) < orderQty) fail(400, 'Estoque insuficiente para este pedido.');
    }
    data.stockApplied = false;
  }

  const record = {
    id: store.id(),
    workspaceId: workspace.id,
    kind,
    title: recordTitle(kind, data),
    data,
    createdBy: user.id,
    createdByName: user.name,
    createdAt: store.now(),
    updatedAt: store.now(),
  };
  store.db.records.unshift(record);
  logActivity({ workspaceId: workspace.id, user, action: 'registro_criado', details: `${kind}: ${record.title}` });

  if (orderProduct) {
    applyStockDelta(workspace, user, orderProduct, -orderQty, `Pedido ${record.title}`);
    record.data.stockApplied = true;
    record.data.stockProductId = orderProduct.id;
    record.data.stockQuantity = orderQty;
    record.updatedAt = store.now();
  }
  if (kind === 'utility_bill') maybeCreateUtilityPendency(workspace, user, record);
  return record;
}

function updateRecord(workspace, user, record, rawPatch) {
  const patch = sanitizeRecordData(record.kind, { ...record.data, ...(rawPatch || {}) });
  const goingToCancel = record.kind === 'order' && patch.status === 'cancelado' && record.data.stockApplied;
  let product = null;
  if (goingToCancel) {
    product = findRecord(record.data.stockProductId || record.data.productId, workspace.id, 'product');
  }
  record.data = patch;
  record.title = recordTitle(record.kind, patch);
  record.updatedAt = store.now();
  if (goingToCancel && product) {
    const qty = Math.max(1, Math.trunc(Number(record.data.stockQuantity || record.data.quantity) || 1));
    applyStockDelta(workspace, user, product, qty, `Cancelamento do pedido ${record.title}`);
    record.data.stockApplied = false;
  }
  logActivity({ workspaceId: workspace.id, user, action: 'registro_atualizado', details: `${record.kind}: ${record.title}` });
  return record;
}

function deleteRecord(workspace, user, record) {
  if (record.kind === 'order' && record.data.stockApplied) {
    const product = findRecord(record.data.stockProductId || record.data.productId, workspace.id, 'product');
    if (product) {
      const qty = Math.max(1, Math.trunc(Number(record.data.stockQuantity || record.data.quantity) || 1));
      applyStockDelta(workspace, user, product, qty, `Exclusão do pedido ${record.title}`);
    }
  }
  store.db.records = (store.db.records || []).filter((item) => item.id !== record.id);
  logActivity({ workspaceId: workspace.id, user, action: 'registro_excluido', details: `${record.kind}: ${record.title}` });
}

function quoteTotalCents(data = {}) {
  if (Number(data.totalCents) > 0) return cleanMoney(data.totalCents);
  let total = 0;
  for (const line of String(data.itemsText || '').split('\n')) {
    const parts = line.split('|').map((part) => part.trim());
    if (parts.length < 3) continue;
    const qty = Number(parts[1].replace(',', '.')) || 0;
    total += Math.round(qty * moneyStringToCents(parts[2]));
  }
  return Math.max(0, total - (Number(data.discountCents) || 0));
}

function addNotification(workspaceId, userId, kind, title, body, dedupeKey, data = {}) {
  store.db.notifications ||= [];
  if (dedupeKey && store.db.notifications.some((item) => item.dedupeKey === dedupeKey)) return null;
  const notification = {
    id: store.id(),
    workspaceId,
    userId,
    kind,
    title,
    body,
    dedupeKey: dedupeKey || '',
    data,
    readAt: null,
    createdAt: store.now(),
  };
  store.db.notifications.unshift(notification);
  return notification;
}

function generateNotifications(workspace, user, todayValue = todayISO()) {
  const today = dateOnly(todayValue) || todayISO();
  const soon = addDays(today, 7);
  const soon30 = addDays(today, 30);
  let created = 0;
  const push = (...args) => { if (addNotification(workspace.id, user.id, ...args)) created += 1; };
  const recordList = (store.db.records || []).filter((item) => item.workspaceId === workspace.id);
  const byKind = (kind) => recordList.filter((item) => item.kind === kind);

  for (const item of store.db.pendencies.filter((entry) => entry.workspaceId === workspace.id && isActiveStatus(entry.status))) {
    if (item.dueAt && item.dueAt < today) {
      push('pendencia_atrasada', `Atrasada: ${item.title}`, `Venceu em ${item.dueAt}. ${item.waitingFor ? `Aguardando ${item.waitingFor}.` : ''}`, `pendency-overdue:${item.id}:${item.dueAt}`, { pendencyId: item.id });
    } else if (item.dueAt && item.dueAt <= soon) {
      push('pendencia_hoje', `Vence em breve: ${item.title}`, `${item.dueAt} · ${item.responsibleName || item.waitingFor || ''}`, `pendency-soon:${item.id}:${item.dueAt}`, { pendencyId: item.id });
    }
    if (item.status === 'aguardando') {
      const days = Math.max(0, daysBetween(dateOnly(item.waitingSince || item.updatedAt || item.createdAt), today));
      if (days >= 3) push('aguardando_resposta', `Sem resposta: ${item.title}`, `${item.waitingFor || 'Terceiro'} está com esta bola há ${days} dias.`, `pendency-waiting:${item.id}:${dateOnly(item.waitingSince || item.updatedAt || item.createdAt)}`, { pendencyId: item.id });
    }
  }

  for (const item of byKind('document')) {
    const expiry = dateOnly(item.data.expiresAt);
    if (expiry && expiry >= today && expiry <= soon30 && !item.data.done) {
      push('documento_vencendo', `Documento vencendo: ${item.title}`, `Vencimento em ${expiry}.`, `document:${item.id}:${expiry}`, { recordId: item.id, kind: item.kind });
    }
  }
  for (const item of byKind('product')) {
    const qty = Number(item.data.stockQty) || 0;
    const min = Number(item.data.minQty) || 0;
    if (min > 0 && qty <= min) push('estoque_minimo', `Estoque mínimo: ${item.title}`, `Quantidade atual ${qty}; mínimo ${min}.`, `stock:${item.id}:${qty}:${min}`, { recordId: item.id, kind: item.kind });
  }
  for (const item of byKind('goal')) {
    const deadline = dateOnly(item.data.deadline);
    const current = Number(item.data.currentCents) || 0;
    const target = Number(item.data.targetCents) || 0;
    if (deadline && deadline >= today && deadline <= soon30 && target && current < target) {
      push('meta_prazo', `Meta perto do prazo: ${item.title}`, `Faltam ${formatLooseMoney(target - current)}.`, `goal:${item.id}:${deadline}`, { recordId: item.id, kind: item.kind });
    }
  }
  for (const item of byKind('pet_care')) {
    const due = dateOnly(item.data.dueDate);
    if (due && due <= soon && !item.data.done && item.data.status !== 'concluido') {
      push('pet_cuidado', `Cuidado do pet: ${item.title}`, `${item.data.petName || ''} · ${due}`, `petcare:${item.id}:${due}`, { recordId: item.id, kind: item.kind });
    }
  }
  for (const item of byKind('opportunity')) {
    const due = dateOnly(item.data.nextFollowUp);
    if (due && due <= today && !['aceito', 'ganho', 'perdido'].includes(String(item.data.stage || '').toLowerCase())) {
      push('followup', `Follow-up: ${item.title}`, `Próximo contato em ${due}.`, `opportunity:${item.id}:${due}`, { recordId: item.id, kind: item.kind });
    }
  }
  for (const item of byKind('event')) {
    const date = dateOnly(item.data.date);
    if (date && date >= today && date <= soon) {
      const pendingGuests = byKind('guest').filter((guest) => guest.data.eventId === item.id && guest.data.rsvp === 'pendente').length;
      push('evento_proximo', `Evento próximo: ${item.title}`, `${pendingGuests} convidado(s) sem confirmação.`, `event:${item.id}:${date}`, { recordId: item.id, kind: item.kind });
    }
  }

  return created;
}

function parseTarget(url) {
  return url.pathname;
}

function serveStatic(req, res, pathname) {
  const requested = pathname === '/' ? 'index.html' : decodeURIComponent(pathname.slice(1));
  const filePath = path.resolve(publicDir, requested);
  if (!filePath.startsWith(publicDir) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    return false;
  }
  const ext = path.extname(filePath).toLowerCase();
  const cache = ['sw.js', 'index.html'].includes(path.basename(filePath)) ? 'no-cache' : 'public, max-age=3600';
  res.writeHead(200, { 'content-type': MIME[ext] || 'application/octet-stream', 'cache-control': cache });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(filePath).pipe(res);
  return true;
}

async function handleApi(req, res, url) {
  const pathname = parseTarget(url);
  const method = req.method;

  if (method === 'GET' && pathname === '/api/health') {
    return sendJson(res, 200, { ok: true, service: 'hoje-pendencias', version: '1.0.0' });
  }

  if (method === 'POST' && pathname === '/api/auth/register') {
    const body = await readJson(req);
    const name = cleanText(body.name, 120);
    const email = cleanText(body.email, 160).toLowerCase();
    const password = String(body.password || '');
    if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'Informe nome e e-mail válidos.');
    if (password.length < 6) fail(400, 'A senha precisa ter pelo menos 6 caracteres.');
    if (store.db.users.some((item) => item.email.toLowerCase() === email)) fail(409, 'Já existe uma conta com este e-mail.');
    const { salt, hash } = hashPassword(password);
    const user = { id: store.id(), name, email, passwordSalt: salt, passwordHash: hash, createdAt: store.now() };
    store.db.users.push(user);
    claimPendingMemberships(user);
    const session = createSession(user);
    return sendJson(res, 201, { user: publicUser(user), token: session.token, expiresAt: session.expiresAt });
  }

  if (method === 'POST' && pathname === '/api/auth/login') {
    const body = await readJson(req);
    const email = cleanText(body.email, 160).toLowerCase();
    const user = store.db.users.find((item) => item.email.toLowerCase() === email);
    if (!user || !verifyPassword(body.password || '', user)) fail(401, 'E-mail ou senha inválidos.');
    claimPendingMemberships(user);
    const session = createSession(user);
    return sendJson(res, 200, { user: publicUser(user), token: session.token, expiresAt: session.expiresAt });
  }

  if (method === 'POST' && pathname === '/api/auth/demo') {
    await readJson(req).catch(() => ({}));
    const email = 'demo@hoje.local';
    let user = store.db.users.find((item) => item.email.toLowerCase() === email);
    if (!user) {
      const { salt, hash } = hashPassword('demo1234');
      user = { id: store.id(), name: 'Demonstração', email, passwordSalt: salt, passwordHash: hash, createdAt: store.now() };
      store.db.users.push(user);
    } else if (!verifyPassword('demo1234', user)) {
      fail(409, 'A conta demo foi alterada. Use registrar para criar sua conta.');
    }
    claimPendingMemberships(user);
    const session = createSession(user);
    return sendJson(res, 200, { user: publicUser(user), token: session.token, expiresAt: session.expiresAt });
  }

  const user = requireAuth(req);

  if (method === 'GET' && pathname === '/api/me') {
    return sendJson(res, 200, { user: publicUser(user) });
  }

  if (method === 'GET' && pathname === '/api/workspaces') {
    const workspaces = store.db.workspaces
      .filter((workspace) => memberOf(workspace, user.id))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    return sendJson(res, 200, { workspaces });
  }

  if (method === 'POST' && pathname === '/api/workspaces') {
    const body = await readJson(req);
    const name = cleanText(body.name, 120);
    if (!name) fail(400, 'Dê um nome ao espaço.');
    const inviteCode = crypto.randomBytes(6).toString('base64url').replace(/[^A-Z0-9]/gi, '').slice(0, 8).toUpperCase() || store.id().slice(0, 8).toUpperCase();
    const workspace = {
      id: store.id(),
      name,
      type: ['casa', 'negocio', 'grupo'].includes(body.type) ? body.type : 'casa',
      inviteCode,
      members: [{ userId: user.id, name: user.name, email: user.email, role: 'owner' }],
      createdAt: store.now(),
    };
    store.db.workspaces.push(workspace);
    logActivity({ workspaceId: workspace.id, user, action: 'espaco_criado', details: name });
    store.save();
    return sendJson(res, 201, { workspace });
  }

  if (method === 'POST' && pathname === '/api/workspaces/join') {
    const body = await readJson(req);
    const code = cleanText(body.code, 20).toUpperCase();
    const workspace = store.db.workspaces.find((item) => item.inviteCode === code);
    if (!workspace) fail(404, 'Código de convite não encontrado.');
    if (!memberOf(workspace, user.id)) {
      workspace.members.push({ userId: user.id, name: user.name, email: user.email, role: 'editor' });
      logActivity({ workspaceId: workspace.id, user, action: 'entrou_no_espaco', details: workspace.name });
      store.save();
    }
    return sendJson(res, 200, { workspace });
  }

  const workspaceMatch = pathname.match(/^\/api\/workspaces\/([^/]+)(?:\/(members|seed))?$/);
  if (workspaceMatch && (method === 'GET' || method === 'POST' || method === 'PATCH')) {
    const workspaceId = workspaceMatch[1];
    const action = workspaceMatch[2] || '';
    if (method === 'GET' && !action) {
      const { workspace } = getWorkspace(workspaceId, user);
      return sendJson(res, 200, { workspace });
    }
    if (method === 'PATCH' && !action) {
      const body = await readJson(req);
      const { workspace } = getWorkspace(workspaceId, user, { writable: true });
      if ('name' in body) workspace.name = cleanText(body.name, 120) || workspace.name;
      if ('type' in body && ['casa', 'negocio', 'grupo'].includes(body.type)) workspace.type = body.type;
      if (body.settings && typeof body.settings === 'object') {
        workspace.settings = { ...(workspace.settings || {}) };
        for (const [key, value] of Object.entries(body.settings)) {
          if (typeof value === 'string') workspace.settings[key] = value.trim().slice(0, 500);
          else if (typeof value === 'number' || typeof value === 'boolean') workspace.settings[key] = value;
        }
      }
      logActivity({ workspaceId, user, action: 'espaco_atualizado', details: workspace.name });
      store.save();
      return sendJson(res, 200, { workspace });
    }
    if (method === 'POST' && action === 'members') {
      const body = await readJson(req);
      const { workspace } = getWorkspace(workspaceId, user, { writable: true });
      const email = cleanText(body.email, 160).toLowerCase();
      const name = cleanText(body.name, 120);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'Informe um e-mail válido para convidar.');
      const existingUser = store.db.users.find((item) => item.email.toLowerCase() === email);
      const member = {
        userId: existingUser?.id || '',
        name: name || existingUser?.name || email.split('@')[0],
        email,
        role: ['viewer', 'editor', 'admin'].includes(body.role) ? body.role : 'editor',
      };
      const existingIndex = workspace.members.findIndex((item) => item.email.toLowerCase() === email);
      if (existingIndex >= 0) workspace.members[existingIndex] = { ...workspace.members[existingIndex], ...member, role: workspace.members[existingIndex].role === 'owner' ? 'owner' : member.role };
      else workspace.members.push(member);
      logActivity({ workspaceId, user, action: 'membro_convidado', details: email });
      store.save();
      return sendJson(res, 200, { workspace });
    }
    if (method === 'POST' && action === 'seed') {
      const body = await readJson(req);
      const { workspace } = getWorkspace(workspaceId, user, { writable: true });
      const created = seedWorkspace(workspace, user, body.today);
      return sendJson(res, 201, { created: created.length, pendencies: created.map(publicPendency) });
    }
  }

  if (pathname.startsWith('/api/pendencies')) {
    const workspaceId = url.searchParams.get('workspaceId') || '';
    if (method === 'GET' && pathname === '/api/pendencies') {
      if (!workspaceId) fail(400, 'Informe workspaceId.');
      getWorkspace(workspaceId, user);
      const pendencies = store.db.pendencies
        .filter((item) => item.workspaceId === workspaceId)
        .sort((a, b) => String(a.dueAt || '9999').localeCompare(String(b.dueAt || '9999')) || b.createdAt.localeCompare(a.createdAt))
        .map(publicPendency);
      return sendJson(res, 200, { pendencies });
    }

    if (method === 'POST' && pathname === '/api/pendencies') {
      const body = await readJson(req);
      const { workspace } = getWorkspace(workspaceId || body.workspaceId, user, { writable: true });
      const pendency = makePendency(workspace, user, body);
      store.save();
      return sendJson(res, 201, { pendency: publicPendency(pendency) });
    }

    const pendencyMatch = pathname.match(/^\/api\/pendencies\/([^/]+)(?:\/(complete|attachments|transactions|splits))?(?:\/([^/]+))?$/);
    if (pendencyMatch) {
      const pendency = store.db.pendencies.find((item) => item.id === pendencyMatch[1]);
      if (!pendency) fail(404, 'Pendência não encontrada.');
      const action = pendencyMatch[2] || '';
      const subId = pendencyMatch[3] || '';
      const { workspace } = getWorkspace(pendency.workspaceId, user, { writable: method !== 'GET' });

      if (method === 'GET' && !action) return sendJson(res, 200, { pendency: publicPendency(pendency) });
      if (method === 'PATCH' && !action) {
        const body = await readJson(req);
        const next = patchPendency(pendency, workspace, user, body);
        store.save();
        return sendJson(res, 200, { pendency: publicPendency(pendency), next: next ? publicPendency(next) : null });
      }
      if (method === 'POST' && action === 'complete') {
        await readJson(req).catch(() => ({}));
        const next = completePendency(pendency, user);
        store.save();
        return sendJson(res, 200, { pendency: publicPendency(pendency), next: next ? publicPendency(next) : null });
      }
      if (method === 'POST' && action === 'transactions') {
        const body = await readJson(req);
        const transaction = makeTransaction(workspace, user, pendency, body);
        let next = null;
        if (body.completePendency && isActiveStatus(pendency.status)) next = completePendency(pendency, user);
        store.save();
        return sendJson(res, 201, { transaction: publicTransaction(transaction), pendency: publicPendency(pendency), next: next ? publicPendency(next) : null });
      }
      if (method === 'POST' && action === 'splits') {
        const body = await readJson(req);
        const participants = normalizeParticipants(body.participants);
        const payerName = cleanText(body.payerName, 120);
        const requestedAmount = cleanMoney(body.amountCents);
        if (payerName && requestedAmount && participants.every((item) => item.paidCents === 0)) {
          const payer = participants.find((item) => item.name === payerName);
          if (payer) payer.paidCents = requestedAmount;
        }
        const amountCents = cleanMoney(body.amountCents ?? pendency.amountCents ?? participants.reduce((sum, item) => sum + item.shareCents, 0));
        const splitError = validateSplit(amountCents, participants);
        if (splitError) fail(400, splitError);
        pendency.direction = 'ratear';
        pendency.amountCents = amountCents;
        pendency.payerName = cleanText(body.payerName, 120);
        pendency.splitParticipants = participants;
        pendency.updatedAt = store.now();
        logActivity({ workspaceId: workspace.id, pendencyId: pendency.id, user, action: 'rateio_definido', details: pendency.title });
        store.save();
        return sendJson(res, 200, { pendency: publicPendency(pendency) });
      }
      if (method === 'POST' && action === 'attachments') {
        const body = await readJson(req);
        const name = cleanText(body.name, 200);
        const dataUrl = String(body.dataUrl || '');
        if (!name || !dataUrl.startsWith('data:')) fail(400, 'Envie um arquivo válido.');
        if (dataUrl.length > 6 * 1024 * 1024) fail(413, 'Arquivo grande demais. Use até 4 MB.');
        const attachment = {
          id: store.id(),
          name,
          type: cleanText(body.type, 100) || 'application/octet-stream',
          size: Number(body.size) || 0,
          dataUrl,
          uploadedBy: user.name,
          createdAt: store.now(),
        };
        pendency.attachments = [...(pendency.attachments || []), attachment];
        pendency.updatedAt = store.now();
        logActivity({ workspaceId: workspace.id, pendencyId: pendency.id, user, action: 'anexo_adicionado', details: name });
        store.save();
        return sendJson(res, 201, { attachment: publicPendency({ attachments: [attachment] }).attachments[0], pendency: publicPendency(pendency) });
      }
      if (method === 'GET' && action === 'attachments' && subId) {
        const attachment = (pendency.attachments || []).find((item) => item.id === subId);
        if (!attachment) fail(404, 'Arquivo não encontrado.');
        const match = String(attachment.dataUrl).match(/^data:([^;,]+)?(;base64)?,(.*)$/s);
        if (!match) fail(400, 'Arquivo inválido.');
        const isBase64 = Boolean(match[2]);
        const payload = isBase64 ? Buffer.from(match[3], 'base64') : Buffer.from(decodeURIComponent(match[3]));
        res.writeHead(200, {
          'content-type': attachment.type || match[1] || 'application/octet-stream',
          'content-length': payload.length,
          'content-disposition': `attachment; filename="${attachment.name.replaceAll('"', '')}"`,
          'cache-control': 'private, no-store',
        });
        return res.end(payload);
      }
      if (method === 'DELETE' && action === 'attachments' && subId) {
        pendency.attachments = (pendency.attachments || []).filter((item) => item.id !== subId);
        pendency.updatedAt = store.now();
        logActivity({ workspaceId: workspace.id, pendencyId: pendency.id, user, action: 'anexo_removido', details: subId });
        store.save();
        return sendJson(res, 200, { pendency: publicPendency(pendency) });
      }
    }
  }

  if (pathname.startsWith('/api/transactions')) {
    const workspaceId = url.searchParams.get('workspaceId') || '';
    if (method === 'GET' && pathname === '/api/transactions') {
      if (!workspaceId) fail(400, 'Informe workspaceId.');
      getWorkspace(workspaceId, user);
      return sendJson(res, 200, { transactions: store.db.transactions.filter((item) => item.workspaceId === workspaceId).map(publicTransaction) });
    }
    if (method === 'POST' && pathname === '/api/transactions') {
      const body = await readJson(req);
      const { workspace } = getWorkspace(workspaceId || body.workspaceId, user, { writable: true });
      const pendency = body.pendencyId ? store.db.pendencies.find((item) => item.id === body.pendencyId) : null;
      const transaction = makeTransaction(workspace, user, pendency, body);
      store.save();
      return sendJson(res, 201, { transaction: publicTransaction(transaction) });
    }
    const receiptFileMatch = pathname.match(/^\/api\/transactions\/([^/]+)\/receipt$/);
    if (method === 'GET' && receiptFileMatch) {
      const transaction = store.db.transactions.find((item) => item.id === receiptFileMatch[1]);
      if (!transaction) fail(404, 'Lançamento não encontrado.');
      getWorkspace(transaction.workspaceId, user);
      const dataUrl = String(transaction.receipt?.dataUrl || '');
      const match = dataUrl.match(/^data:([^;,]+)?(;base64)?,(.*)$/s);
      if (!match) fail(404, 'Recibo não encontrado para este lançamento.');
      const payload = match[2] ? Buffer.from(match[3], 'base64') : Buffer.from(decodeURIComponent(match[3]));
      const contentType = transaction.receipt?.type || match[1] || 'application/octet-stream';
      const fileName = String(transaction.receipt?.name || transaction.receipt?.fileName || 'recibo').replaceAll('"', '');
      res.writeHead(200, {
        'content-type': contentType,
        'content-length': payload.length,
        'content-disposition': `inline; filename="${fileName}"`,
        'cache-control': 'private, no-store',
      });
      return res.end(payload);
    }
    const txMatch = pathname.match(/^\/api\/transactions\/([^/]+)$/);
    if (method === 'PATCH' && txMatch) {
      const body = await readJson(req);
      const transaction = store.db.transactions.find((item) => item.id === txMatch[1]);
      if (!transaction) fail(404, 'Lançamento não encontrado.');
      getWorkspace(transaction.workspaceId, user, { writable: true });
      if ('title' in body) transaction.title = cleanText(body.title, 220);
      if ('amountCents' in body) transaction.amountCents = cleanMoney(body.amountCents);
      if ('kind' in body && ['pagamento', 'recebimento'].includes(body.kind)) transaction.kind = body.kind;
      if ('method' in body) transaction.method = cleanText(body.method, 80);
      if ('category' in body) transaction.category = cleanText(body.category, 120);
      if ('date' in body) transaction.date = dateOnly(body.date) || transaction.date;
      if ('notes' in body) transaction.notes = cleanText(body.notes, 500);
      logActivity({ workspaceId: transaction.workspaceId, pendencyId: transaction.pendencyId, user, action: 'lancamento_atualizado', details: transaction.title });
      store.save();
      return sendJson(res, 200, { transaction: publicTransaction(transaction) });
    }
  }

  if (method === 'GET' && pathname === '/api/receipts/status') {
    return sendJson(res, 200, { aiConfigured: receiptAiConfigured(process.env) });
  }

  if (method === 'POST' && pathname === '/api/receipts/scan') {
    const body = await readJson(req);
    const { workspace } = getWorkspace(body.workspaceId || url.searchParams.get('workspaceId') || '', user, { writable: true });
    const dataUrl = String(body.dataUrl || '');
    if (!dataUrl) fail(400, 'Envie a foto ou o PDF do recibo.');
    if (dataUrl.length > 7 * 1024 * 1024) fail(413, 'Arquivo grande demais para leitura. Use até 5 MB.');
    if (!receiptAiConfigured(process.env)) {
      return sendJson(res, 200, { aiConfigured: false, extraction: null, insights: [] });
    }
    let extraction;
    try {
      extraction = await extractReceipt({ dataUrl, today: body.today || todayISO(), env: process.env });
    } catch (error) {
      fail(502, error.message || 'Não foi possível ler o recibo.');
    }
    const transactions = store.db.transactions.filter((item) => item.workspaceId === workspace.id);
    const budgets = (store.db.records || []).filter((item) => item.workspaceId === workspace.id && item.kind === 'budget');
    const insights = analyzeReceipt(extraction, { transactions, budgets, today: body.today || todayISO() });
    return sendJson(res, 200, { aiConfigured: true, extraction, insights });
  }

  if (method === 'POST' && pathname === '/api/receipts') {
    const body = await readJson(req);
    const workspaceId = body.workspaceId || url.searchParams.get('workspaceId') || '';
    const { workspace } = getWorkspace(workspaceId, user, { writable: true });
    const merchant = cleanText(body.merchant || body.title, 220);
    if (!merchant) fail(400, 'Informe o estabelecimento.');
    const amountCents = cleanMoney(body.amountCents);
    if (!amountCents) fail(400, 'Informe o valor total.');
    const dataUrl = String(body.dataUrl || '');
    if (dataUrl && dataUrl.length > 8 * 1024 * 1024) fail(413, 'Foto/PDF grande demais. Use até 5 MB.');
    let pendency = null;
    if (body.pendencyId) {
      pendency = store.db.pendencies.find((item) => item.id === body.pendencyId && item.workspaceId === workspace.id) || null;
      if (!pendency) fail(404, 'Pendência vinculada não encontrada.');
    }
    const mediaType = String(body.fileType || (dataUrl.match(/^data:([^;,]+)/)?.[1] || '')).trim();
    const items = (Array.isArray(body.items) ? body.items : [])
      .map((item) => ({
        name: cleanText(item?.name, 200),
        quantity: Number(item?.quantity) > 0 ? Number(item.quantity) : 1,
        unitCents: cleanMoney(item?.unitCents),
        totalCents: cleanMoney(item?.totalCents),
      }))
      .filter((item) => item.name)
      .slice(0, 60);
    const transaction = makeTransaction(workspace, user, pendency, {
      title: merchant,
      kind: 'pagamento',
      amountCents,
      date: dateOnly(body.date) || todayISO(),
      category: cleanText(body.category, 120),
      method: cleanText(body.method, 80) || 'Pix',
      accountId: cleanText(body.accountId, 120),
      paidByName: cleanText(body.paidByName, 120),
      notes: cleanText(body.notes, 500),
      pendencyId: pendency?.id || '',
    });
    transaction.receipt = {
      name: cleanText(body.fileName || 'Recibo', 220) || 'Recibo',
      type: mediaType || 'application/octet-stream',
      merchant,
      cnpj: String(body.cnpj || '').replace(/\D/g, ''),
      accessKey: (() => { const digits = String(body.accessKey || '').replace(/\D/g, ''); return digits.length === 44 ? digits : ''; })(),
      documentType: cleanText(body.documentType, 80) || 'outro',
      installments: Math.max(1, Math.trunc(Number(body.installments) || 1)),
      items,
      readByAi: Boolean(body.readByAi),
      dataUrl,
      createdAt: store.now(),
    };
    let next = null;
    if (pendency && body.completePendency && isActiveStatus(pendency.status)) {
      next = completePendency(pendency, user);
    }
    store.save();
    return sendJson(res, 201, { transaction: publicTransaction(transaction), next: next ? publicPendency(next) : null });
  }

  if (method === 'GET' && pathname === '/api/summary') {
    const workspaceId = url.searchParams.get('workspaceId') || '';
    if (!workspaceId) fail(400, 'Informe workspaceId.');
    getWorkspace(workspaceId, user);
    const pendencies = store.db.pendencies.filter((item) => item.workspaceId === workspaceId);
    const transactions = store.db.transactions.filter((item) => item.workspaceId === workspaceId);
    return sendJson(res, 200, { summary: summarize({ pendencies, transactions }, url.searchParams.get('today') || todayISO()) });
  }

  if (method === 'GET' && pathname === '/api/documents') {
    const workspaceId = url.searchParams.get('workspaceId') || '';
    if (!workspaceId) fail(400, 'Informe workspaceId.');
    getWorkspace(workspaceId, user);
    const pendencies = store.db.pendencies.filter((item) => item.workspaceId === workspaceId);
    const documents = [];
    const missing = [];
    for (const pendency of pendencies) {
      for (const attachment of pendency.attachments || []) {
        documents.push({ pendencyId: pendency.id, pendencyTitle: pendency.title, dueAt: pendency.dueAt, status: pendency.status, attachment: publicPendency({ attachments: [attachment] }).attachments[0] });
      }
      for (const item of pendency.checklist || []) {
        if (item.isDocument && !item.done && isActiveStatus(pendency.status)) {
          missing.push({ pendencyId: pendency.id, pendencyTitle: pendency.title, dueAt: pendency.dueAt, waitingFor: pendency.waitingFor, item });
        }
      }
    }
    for (const tx of store.db.transactions.filter((item) => item.workspaceId === workspaceId && item.receipt?.dataUrl)) {
      documents.push({
        pendencyId: tx.pendencyId || '',
        transactionId: tx.id,
        pendencyTitle: `Recibo · ${tx.title} · ${formatLooseMoney(tx.amountCents)}`,
        dueAt: tx.date,
        status: 'concluida',
        attachment: {
          id: tx.id,
          name: tx.receipt.name || tx.receipt.fileName || 'Recibo',
          uploadedBy: tx.paidByName || '',
          type: tx.receipt.type || '',
        },
        href: `/api/transactions/${tx.id}/receipt`,
      });
    }
    return sendJson(res, 200, { documents, missing });
  }

  if (method === 'GET' && pathname === '/api/activities') {
    const workspaceId = url.searchParams.get('workspaceId') || '';
    if (!workspaceId) fail(400, 'Informe workspaceId.');
    getWorkspace(workspaceId, user);
    const pendencyId = url.searchParams.get('pendencyId');
    const activities = store.db.activities
      .filter((item) => item.workspaceId === workspaceId && (!pendencyId || item.pendencyId === pendencyId))
      .slice(0, 200);
    return sendJson(res, 200, { activities });
  }

  if (method === 'GET' && pathname === '/api/export') {
    const workspaceId = url.searchParams.get('workspaceId') || '';
    const format = url.searchParams.get('format') || 'json';
    if (!workspaceId) fail(400, 'Informe workspaceId.');
    const { workspace } = getWorkspace(workspaceId, user);
    const pendencies = store.db.pendencies.filter((item) => item.workspaceId === workspaceId);
    const transactions = store.db.transactions.filter((item) => item.workspaceId === workspaceId);
    if (format === 'csv') {
      const header = ['titulo', 'status', 'categoria', 'vencimento', 'responsavel', 'aguardando', 'valor_centavos', 'tipo_financeiro', 'notas'];
      const rows = pendencies.map((item) => [item.title, item.status, item.category, item.dueAt, item.responsibleName, item.waitingFor, item.amountCents, item.direction, item.notes]);
      const body = [header, ...rows].map((row) => row.map(csvEscape).join(',')).join('\n');
      res.writeHead(200, {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': `attachment; filename="pendencias-${workspace.id}.csv"`,
      });
      return res.end(`\ufeff${body}`);
    }
    return sendJson(res, 200, {
      workspace,
      pendencies: pendencies.map(publicPendency),
      transactions: transactions.map(publicTransaction),
      records: (store.db.records || []).filter((item) => item.workspaceId === workspaceId),
      notifications: (store.db.notifications || []).filter((item) => item.workspaceId === workspaceId && item.userId === user.id),
      exportedAt: store.now(),
    });
  }

  if (method === 'POST' && pathname === '/api/import') {
    const body = await readJson(req);
    const workspaceId = body.workspaceId || url.searchParams.get('workspaceId') || '';
    const rows = Array.isArray(body.rows) ? body.rows : [];
    const { workspace } = getWorkspace(workspaceId, user, { writable: true });
    const created = [];
    const errors = [];
    rows.forEach((row, index) => {
      try {
        created.push(makePendency(workspace, user, row, { createdViaImport: true }));
      } catch (error) {
        errors.push({ row: index + 1, error: error.message });
      }
    });
    store.save();
    return sendJson(res, 201, { created: created.length, errors, pendencies: created.map(publicPendency) });
  }

  if (pathname === '/api/records') {
    const workspaceId = url.searchParams.get('workspaceId') || '';
    if (method === 'GET') {
      if (!workspaceId) fail(400, 'Informe workspaceId.');
      getWorkspace(workspaceId, user);
      const kind = url.searchParams.get('kind') || '';
      const records = (store.db.records || []).filter((item) => item.workspaceId === workspaceId && (!kind || item.kind === kind));
      return sendJson(res, 200, { records });
    }
    if (method === 'POST') {
      const body = await readJson(req);
      const { workspace } = getWorkspace(workspaceId || body.workspaceId, user, { writable: true });
      const record = createRecord(workspace, user, body.kind, body.data || {});
      store.save();
      return sendJson(res, 201, { record });
    }
  }

  const recordMatch = pathname.match(/^\/api\/records\/([^/]+)$/);
  if (recordMatch) {
    const record = (store.db.records || []).find((item) => item.id === recordMatch[1]);
    if (!record) fail(404, 'Registro não encontrado.');
    const { workspace } = getWorkspace(record.workspaceId, user, { writable: method !== 'GET' });
    if (method === 'GET') return sendJson(res, 200, { record });
    if (method === 'PATCH') {
      const body = await readJson(req);
      updateRecord(workspace, user, record, body.data || body);
      store.save();
      return sendJson(res, 200, { record });
    }
    if (method === 'DELETE') {
      deleteRecord(workspace, user, record);
      store.save();
      return sendJson(res, 200, { ok: true });
    }
  }

  if (method === 'POST' && pathname === '/api/business/stock-move') {
    const body = await readJson(req);
    const product = (store.db.records || []).find((item) => item.id === body.productId && item.kind === 'product');
    if (!product) fail(404, 'Produto não encontrado.');
    const { workspace } = getWorkspace(body.workspaceId || product.workspaceId, user, { writable: true });
    if (product.workspaceId !== workspace.id) fail(400, 'Produto não pertence a este espaço.');
    const movement = applyStockDelta(workspace, user, product, body.delta, body.reason || 'Ajuste manual');
    store.save();
    return sendJson(res, 200, { product, movement });
  }

  const goalContributeMatch = pathname.match(/^\/api\/finance\/goals\/([^/]+)\/contribute$/);
  if (method === 'POST' && goalContributeMatch) {
    const body = await readJson(req);
    const goal = (store.db.records || []).find((item) => item.id === goalContributeMatch[1] && item.kind === 'goal');
    if (!goal) fail(404, 'Meta não encontrada.');
    const { workspace } = getWorkspace(goal.workspaceId, user, { writable: true });
    const amountCents = cleanMoney(body.amountCents);
    if (!amountCents) fail(400, 'Informe um valor maior que zero.');
    const withdrawal = body.direction === 'retirada';
    const current = Math.max(0, (Number(goal.data.currentCents) || 0) + (withdrawal ? -amountCents : amountCents));
    goal.data.currentCents = current;
    if (Number(goal.data.targetCents) > 0 && current >= Number(goal.data.targetCents)) goal.data.status = 'concluida';
    goal.updatedAt = store.now();
    const transaction = makeTransaction(workspace, user, null, {
      title: `${withdrawal ? 'Retirada' : 'Aporte'} — meta ${goal.title}`,
      kind: withdrawal ? 'recebimento' : 'pagamento',
      amountCents,
      method: body.method || 'Pix',
      date: body.date,
      category: 'Metas',
      accountId: body.accountId || '',
      notes: body.notes || '',
    });
    store.save();
    return sendJson(res, 200, { goal, transaction });
  }

  const debtPayMatch = pathname.match(/^\/api\/finance\/debts\/([^/]+)\/pay$/);
  if (method === 'POST' && debtPayMatch) {
    const body = await readJson(req);
    const debt = (store.db.records || []).find((item) => item.id === debtPayMatch[1] && item.kind === 'debt');
    if (!debt) fail(404, 'Dívida não encontrada.');
    const { workspace } = getWorkspace(debt.workspaceId, user, { writable: true });
    const amountCents = cleanMoney(body.amountCents);
    if (!amountCents) fail(400, 'Informe um valor maior que zero.');
    debt.data.balanceCents = Math.max(0, (Number(debt.data.balanceCents) || 0) - amountCents);
    if (debt.data.balanceCents === 0) debt.data.status = 'paga';
    debt.updatedAt = store.now();
    const transaction = makeTransaction(workspace, user, null, {
      title: `Pagamento — ${debt.title}`,
      kind: 'pagamento',
      amountCents,
      method: body.method || 'Pix',
      date: body.date,
      category: 'Dívidas',
      accountId: body.accountId || '',
      notes: body.notes || '',
    });
    store.save();
    return sendJson(res, 200, { debt, transaction });
  }

  const quoteConvertMatch = pathname.match(/^\/api\/business\/quotes\/([^/]+)\/convert$/);
  if (method === 'POST' && quoteConvertMatch) {
    const body = await readJson(req);
    const quote = (store.db.records || []).find((item) => item.id === quoteConvertMatch[1] && item.kind === 'quote');
    if (!quote) fail(404, 'Orçamento não encontrado.');
    const { workspace } = getWorkspace(quote.workspaceId, user, { writable: true });
    const totalCents = quoteTotalCents(quote.data);
    if (!totalCents) fail(400, 'Orçamento sem total. Revise os itens (descrição | quantidade | preço).');
    const pendency = makePendency(workspace, user, {
      title: `Receber orçamento — ${quote.title}`,
      category: 'Vendas',
      direction: 'receber',
      amountCents: totalCents,
      dueAt: dateOnly(body.dueAt || quote.data.validUntil) || addDays(todayISO(), 7),
      waitingFor: quote.data.clientName || '',
      responsibleUserId: user.id,
      notes: 'Gerado a partir de orçamento aprovado.',
    });
    quote.data.status = 'aprovada';
    quote.data.convertedPendencyId = pendency.id;
    quote.updatedAt = store.now();
    store.save();
    return sendJson(res, 201, { quote, pendency: publicPendency(pendency) });
  }

  if (method === 'POST' && pathname === '/api/finance/simulate-investment') {
    const body = await readJson(req);
    return sendJson(res, 200, { simulation: simulateInvestment(body) });
  }

  if (method === 'POST' && pathname === '/api/finance/simulate-debt') {
    const body = await readJson(req);
    let debts = Array.isArray(body.debts) ? body.debts : [];
    if (!debts.length && body.workspaceId) {
      getWorkspace(body.workspaceId, user);
      debts = (store.db.records || [])
        .filter((item) => item.workspaceId === body.workspaceId && item.kind === 'debt' && item.data.status !== 'paga')
        .map((item) => ({ id: item.id, name: item.title, ...item.data }));
    }
    const result = simulateDebtPayoff(debts, { extraCents: body.extraCents, strategy: body.strategy || 'avalanche' });
    return sendJson(res, 200, { result });
  }

  if (method === 'POST' && pathname === '/api/business/pricing') {
    const body = await readJson(req);
    return sendJson(res, 200, { pricing: calculateSuggestedPrice(body) });
  }

  if (method === 'GET' && pathname === '/api/finance/dashboard') {
    const workspaceId = url.searchParams.get('workspaceId') || '';
    if (!workspaceId) fail(400, 'Informe workspaceId.');
    getWorkspace(workspaceId, user);
    const today = dateOnly(url.searchParams.get('today')) || todayISO();
    const records = (store.db.records || []).filter((item) => item.workspaceId === workspaceId);
    const transactions = store.db.transactions.filter((item) => item.workspaceId === workspaceId);
    const pendencies = store.db.pendencies.filter((item) => item.workspaceId === workspaceId);
    const accounts = records.filter((item) => item.kind === 'account').map((item) => {
      const accountTx = transactions.filter((tx) => tx.accountId === item.id);
      const movement = accountTx.reduce((sum, tx) => sum + (tx.kind === 'recebimento' ? tx.amountCents : -tx.amountCents), 0);
      return { record: item, initialCents: Number(item.data.balanceCents) || 0, movementCents: movement, balanceCents: (Number(item.data.balanceCents) || 0) + movement };
    });
    const currentMonth = today.slice(0, 7);
    const categoryMap = new Map();
    for (const tx of transactions.filter((item) => String(item.date || '').startsWith(currentMonth))) {
      const category = tx.category || 'Geral';
      if (!categoryMap.has(category)) categoryMap.set(category, { category, incomeCents: 0, expenseCents: 0 });
      const bucket = categoryMap.get(category);
      if (tx.kind === 'recebimento') bucket.incomeCents += tx.amountCents;
      else bucket.expenseCents += tx.amountCents;
    }
    const budgets = records.filter((item) => item.kind === 'budget').map((item) => {
      const category = String(item.data.category || '').toLowerCase();
      const month = item.data.month || currentMonth;
      const spentCents = transactions
        .filter((tx) => tx.kind === 'pagamento' && String(tx.date || '').startsWith(month) && String(tx.category || '').toLowerCase() === category)
        .reduce((sum, tx) => sum + tx.amountCents, 0);
      return { record: item, spentCents, remainingCents: (Number(item.data.limitCents) || 0) - spentCents };
    });
    const debts = records.filter((item) => item.kind === 'debt' && item.data.status !== 'paga');
    const goals = records.filter((item) => item.kind === 'goal');
    const subscriptions = records.filter((item) => item.kind === 'subscription' && item.data.status !== 'cancelada');
    const subscriptionsMonthlyCents = subscriptions.reduce((sum, item) => sum + (Number(item.data.amountCents) || 0), 0);
    const betKeywords = ['bet', 'aposta', 'cassino', 'tigrinho', 'jogo'];
    const since30 = addDays(today, -30);
    const betsTransactions = transactions.filter((tx) => tx.kind === 'pagamento' && tx.date >= since30 && betKeywords.some((word) => `${tx.title} ${tx.category} ${tx.notes}`.toLowerCase().includes(word)));
    const betsPendencies = pendencies.filter((item) => isActiveStatus(item.status) && betKeywords.some((word) => `${item.title} ${item.category} ${item.notes}`.toLowerCase().includes(word)));
    const payableNext30 = pendencies
      .filter((item) => isActiveStatus(item.status) && ['pagar', 'reembolsar'].includes(item.direction) && (!item.dueAt || item.dueAt <= addDays(today, 30)))
      .reduce((sum, item) => sum + (Number(item.amountCents) || 0), 0);
    const goalsMonthlyCents = goals.reduce((sum, item) => sum + (Number(item.data.monthlyCents) || 0), 0);
    const accountsTotalCents = accounts.reduce((sum, item) => sum + item.balanceCents, 0);
    return sendJson(res, 200, {
      dashboard: {
        accounts,
        accountsTotalCents,
        categories: [...categoryMap.values()].sort((a, b) => b.expenseCents - a.expenseCents),
        budgets,
        cashflow: monthlyCashflow(transactions, 6, today),
        debts: {
          records: debts,
          totalBalanceCents: debts.reduce((sum, item) => sum + (Number(item.data.balanceCents) || 0), 0),
          totalMinimumCents: debts.reduce((sum, item) => sum + (Number(item.data.minPaymentCents) || 0), 0),
        },
        goals: {
          records: goals,
          targetCents: goals.reduce((sum, item) => sum + (Number(item.data.targetCents) || 0), 0),
          currentCents: goals.reduce((sum, item) => sum + (Number(item.data.currentCents) || 0), 0),
          monthlyCents: goalsMonthlyCents,
        },
        subscriptions: { monthlyCents: subscriptionsMonthlyCents, annualCents: subscriptionsMonthlyCents * 12, records: subscriptions },
        bets: {
          last30Cents: betsTransactions.reduce((sum, item) => sum + item.amountCents, 0),
          transactions: betsTransactions,
          pendencies: betsPendencies.map(publicPendency),
        },
        utilityAnomalies: detectUtilityAnomalies(records.filter((item) => item.kind === 'utility_bill')),
        safeToSpendCents: accountsTotalCents - payableNext30 - goalsMonthlyCents,
        payableNext30Cents: payableNext30,
      },
    });
  }

  if (method === 'GET' && pathname === '/api/business/dashboard') {
    const workspaceId = url.searchParams.get('workspaceId') || '';
    if (!workspaceId) fail(400, 'Informe workspaceId.');
    getWorkspace(workspaceId, user);
    const today = dateOnly(url.searchParams.get('today')) || todayISO();
    const records = (store.db.records || []).filter((item) => item.workspaceId === workspaceId);
    const pendencies = store.db.pendencies.filter((item) => item.workspaceId === workspaceId);
    const products = records.filter((item) => item.kind === 'product');
    const opportunities = records.filter((item) => item.kind === 'opportunity');
    const quotes = records.filter((item) => item.kind === 'quote');
    const orders = records.filter((item) => item.kind === 'order');
    const receivables = pendencies.filter((item) => isActiveStatus(item.status) && item.direction === 'receber');
    const stageTotals = {};
    for (const item of opportunities) {
      const stage = item.data.stage || 'novo';
      stageTotals[stage] = (stageTotals[stage] || 0) + (Number(item.data.valueCents) || 0);
    }
    return sendJson(res, 200, {
      dashboard: {
        stockValueCents: products.reduce((sum, item) => sum + (Number(item.data.costCents) || 0) * (Number(item.data.stockQty) || 0), 0),
        potentialSaleValueCents: products.reduce((sum, item) => sum + (Number(item.data.priceCents) || 0) * (Number(item.data.stockQty) || 0), 0),
        lowStock: products.filter((item) => Number(item.data.minQty) > 0 && (Number(item.data.stockQty) || 0) <= Number(item.data.minQty)),
        opportunities: { count: opportunities.length, stageTotals, weightedCents: opportunities.reduce((sum, item) => sum + Math.round((Number(item.data.valueCents) || 0) * (Number(item.data.probability) || 0) / 100), 0) },
        quotes: {
          records: quotes,
          pendingCents: quotes.filter((item) => ['enviada', 'pendente', 'orcamento_enviado'].includes(String(item.data.status || '').toLowerCase())).reduce((sum, item) => sum + quoteTotalCents(item.data), 0),
          expired: quotes.filter((item) => item.data.validUntil && item.data.validUntil < today && !['aprovada', 'recusada'].includes(String(item.data.status || '').toLowerCase())),
        },
        orders: { count: orders.length, revenueCents: orders.filter((item) => !['cancelado'].includes(String(item.data.status || '').toLowerCase())).reduce((sum, item) => sum + (Number(item.data.totalCents) || 0), 0) },
        receivables: {
          totalCents: receivables.reduce((sum, item) => sum + (Number(item.amountCents) || 0), 0),
          overdueCents: receivables.filter((item) => item.dueAt && item.dueAt < today).reduce((sum, item) => sum + (Number(item.amountCents) || 0), 0),
          records: receivables.map(publicPendency),
        },
        team: {
          employees: records.filter((item) => item.kind === 'employee').length,
          shiftsNext7: records.filter((item) => item.kind === 'shift' && item.data.date >= today && item.data.date <= addDays(today, 7)).length,
          workedMinutes: records.filter((item) => item.kind === 'time_entry').reduce((sum, item) => sum + (Number(item.data.workedMinutes) || 0) + (Number(item.data.extraMinutes) || 0), 0),
        },
      },
    });
  }

  if (method === 'GET' && pathname === '/api/life/dashboard') {
    const workspaceId = url.searchParams.get('workspaceId') || '';
    if (!workspaceId) fail(400, 'Informe workspaceId.');
    getWorkspace(workspaceId, user);
    const today = dateOnly(url.searchParams.get('today')) || todayISO();
    const weekStart = addDays(today, -6);
    const records = (store.db.records || []).filter((item) => item.workspaceId === workspaceId);
    const inWeek = (value) => value && value >= weekStart && value <= today;
    const events = records.filter((item) => item.kind === 'event' && item.data.date >= today).sort((a, b) => String(a.data.date).localeCompare(String(b.data.date)));
    return sendJson(res, 200, {
      dashboard: {
        events,
        pendingGuests: records.filter((item) => item.kind === 'guest' && item.data.rsvp === 'pendente').length,
        petCareDue: records.filter((item) => item.kind === 'pet_care' && item.data.dueDate && item.data.dueDate <= addDays(today, 7) && !item.data.done),
        studyMinutesWeek: records.filter((item) => item.kind === 'study_session' && inWeek(item.data.date || item.data.plannedDate)).reduce((sum, item) => sum + (Number(item.data.minutesDone) || 0), 0),
        workoutCountWeek: records.filter((item) => item.kind === 'workout_session' && inWeek(item.data.date)).length,
        habitEntriesWeek: records.filter((item) => item.kind === 'habit_entry' && inWeek(item.data.date)).length,
        shoppingPendingCents: records.filter((item) => item.kind === 'shopping_item' && item.data.status !== 'comprado').reduce((sum, item) => sum + (Number(item.data.unitPriceCents) || 0) * (Number(item.data.quantity) || 1), 0),
        pantryExpiring: records.filter((item) => item.kind === 'pantry_item' && item.data.expiryDate && item.data.expiryDate >= today && item.data.expiryDate <= addDays(today, 30)),
      },
    });
  }

  if (method === 'GET' && pathname === '/api/search') {
    const workspaceId = url.searchParams.get('workspaceId') || '';
    const query = String(url.searchParams.get('q') || '').trim().toLowerCase();
    if (!workspaceId) fail(400, 'Informe workspaceId.');
    getWorkspace(workspaceId, user);
    if (query.length < 2) return sendJson(res, 200, { results: [] });
    const results = [];
    for (const item of store.db.pendencies.filter((entry) => entry.workspaceId === workspaceId)) {
      if (`${item.title} ${item.notes} ${item.category} ${item.waitingFor} ${item.responsibleName}`.toLowerCase().includes(query)) {
        results.push({ type: 'pendency', id: item.id, title: item.title, subtitle: `${item.status} · ${item.dueAt || 'sem prazo'}` });
      }
    }
    for (const item of (store.db.records || []).filter((entry) => entry.workspaceId === workspaceId)) {
      if (`${item.title} ${JSON.stringify(item.data)}`.toLowerCase().includes(query)) {
        results.push({ type: 'record', kind: item.kind, id: item.id, title: item.title, subtitle: item.kind });
      }
    }
    for (const item of store.db.transactions.filter((entry) => entry.workspaceId === workspaceId)) {
      const receiptText = `${item.receipt?.merchant || ''} ${(item.receipt?.items || []).map((receiptItem) => receiptItem.name || '').join(' ')}`;
      if (`${item.title} ${item.category} ${item.method} ${receiptText}`.toLowerCase().includes(query)) {
        results.push({ type: 'transaction', id: item.id, title: item.title, subtitle: `${item.date || ''} · ${formatLooseMoney(item.amountCents)}` });
      }
    }
    return sendJson(res, 200, { results: results.slice(0, 60) });
  }

  if (pathname.startsWith('/api/notifications')) {
    const workspaceId = url.searchParams.get('workspaceId') || '';
    if (method === 'GET' && pathname === '/api/notifications') {
      if (!workspaceId) fail(400, 'Informe workspaceId.');
      const { workspace } = getWorkspace(workspaceId, user);
      const created = generateNotifications(workspace, user, url.searchParams.get('today') || todayISO());
      if (created) store.save();
      const notifications = (store.db.notifications || []).filter((item) => item.workspaceId === workspaceId && item.userId === user.id);
      return sendJson(res, 200, { notifications, unreadCount: notifications.filter((item) => !item.readAt).length, generated: created });
    }
    if (method === 'POST' && pathname === '/api/notifications/generate') {
      const body = await readJson(req);
      const { workspace } = getWorkspace(workspaceId || body.workspaceId, user);
      const created = generateNotifications(workspace, user, body.today || todayISO());
      store.save();
      const notifications = (store.db.notifications || []).filter((item) => item.workspaceId === workspace.id && item.userId === user.id);
      return sendJson(res, 200, { created, notifications, unreadCount: notifications.filter((item) => !item.readAt).length });
    }
    if (method === 'POST' && pathname === '/api/notifications/read-all') {
      const body = await readJson(req);
      const targetWorkspaceId = workspaceId || body.workspaceId;
      getWorkspace(targetWorkspaceId, user, { writable: true });
      for (const item of store.db.notifications || []) {
        if (item.workspaceId === targetWorkspaceId && item.userId === user.id && !item.readAt) item.readAt = store.now();
      }
      store.save();
      return sendJson(res, 200, { ok: true });
    }
    const notificationMatch = pathname.match(/^\/api\/notifications\/([^/]+)\/read$/);
    if (method === 'PATCH' && notificationMatch) {
      const body = await readJson(req);
      const notification = (store.db.notifications || []).find((item) => item.id === notificationMatch[1] && item.userId === user.id);
      if (!notification) fail(404, 'Notificação não encontrada.');
      notification.readAt = body.read === false ? null : store.now();
      store.save();
      return sendJson(res, 200, { notification });
    }
  }

  if (method === 'POST' && pathname === '/api/import-records') {
    const body = await readJson(req);
    const workspaceId = body.workspaceId || url.searchParams.get('workspaceId') || '';
    const rows = Array.isArray(body.rows) ? body.rows : [];
    const { workspace } = getWorkspace(workspaceId, user, { writable: true });
    const created = [];
    const errors = [];
    rows.forEach((row, index) => {
      try { created.push(createRecord(workspace, user, body.kind, row)); }
      catch (error) { errors.push({ row: index + 1, error: error.message }); }
    });
    store.save();
    return sendJson(res, 201, { created: created.length, errors, records: created });
  }

  if (method === 'GET' && pathname === '/api/export-records') {
    const workspaceId = url.searchParams.get('workspaceId') || '';
    const kind = url.searchParams.get('kind') || '';
    const format = url.searchParams.get('format') || 'json';
    if (!workspaceId) fail(400, 'Informe workspaceId.');
    getWorkspace(workspaceId, user);
    const records = (store.db.records || []).filter((item) => item.workspaceId === workspaceId && (!kind || item.kind === kind));
    if (format === 'csv') {
      const headers = new Set(['id', 'kind', 'title', 'createdAt', 'updatedAt']);
      for (const record of records) for (const key of Object.keys(record.data || {})) if (!key.includes('DataUrl')) headers.add(key);
      const headerList = [...headers];
      const lines = records.map((record) => headerList.map((header) => csvEscape(
        header === 'id' ? record.id
          : header === 'kind' ? record.kind
            : header === 'title' ? record.title
              : header === 'createdAt' ? record.createdAt
                : header === 'updatedAt' ? record.updatedAt
                  : record.data?.[header],
      )).join(','));
      res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="registros-${kind || 'todos'}.csv"` });
      return res.end(`\ufeff${[headerList.map(csvEscape).join(','), ...lines].join('\n')}`);
    }
    return sendJson(res, 200, { records, exportedAt: store.now() });
  }

  fail(404, 'Rota não encontrada.');
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  try {
    if (url.pathname.startsWith('/api/')) {
      await handleApi(req, res, url);
      return;
    }
    if ((req.method === 'GET' || req.method === 'HEAD') && serveStatic(req, res, url.pathname)) return;
    sendJson(res, 404, { error: 'Não encontrado.' });
  } catch (error) {
    if (!res.headersSent) sendError(res, error);
    else res.destroy(error);
  }
});

server.listen(port, '0.0.0.0', () => {
  console.log(`Hoje — pendências em http://localhost:${port}`);
});
