export const RECEIPT_CATEGORIES = [
  'Mercado', 'Restaurante', 'Delivery', 'Farmácia', 'Saúde', 'Transporte', 'Combustível',
  'Casa', 'Manutenção', 'Contas', 'Educação', 'Lazer', 'Vestuário', 'Pet', 'Beleza',
  'Eletrônicos', 'Serviços', 'Negócio', 'Impostos', 'Outros',
];

export const RECEIPT_PAYMENT_METHODS = [
  'Pix', 'Cartão', 'Cartão de crédito', 'Cartão de débito', 'Dinheiro', 'Boleto',
  'Transferência', 'Vale-refeição',
];

const DOCUMENT_TYPES = ['cupom_fiscal', 'nfce', 'nfe', 'recibo', 'comprovante_pagamento', 'fatura', 'outro'];
const CONFIDENCES = ['alta', 'media', 'baixa'];
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

export function receiptAiConfigured(env = process.env) {
  return Boolean(String(env?.ANTHROPIC_API_KEY || '').trim());
}

function fold(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function canonicalFromList(value, list) {
  const wanted = fold(value);
  return list.find((item) => fold(item) === wanted) || '';
}

function cleanString(value, max = 300) {
  return String(value ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
}

function toCents(value) {
  if (value === null || value === undefined || value === '') return 0;
  if (typeof value === 'number') return Math.max(0, Math.round(value));
  const raw = String(value).replace(/[^\d,.-]/g, '');
  if (!raw) return 0;
  const normalized = raw.includes(',') && raw.includes('.')
    ? raw.replaceAll('.', '').replace(',', '.')
    : raw.replace(',', '.');
  const number = Number(normalized);
  if (!Number.isFinite(number)) return 0;
  // Valores vindos no schema já são centavos; strings monetárias com decimal são reais.
  const cents = /[.,]/.test(raw) && !/^\d+$/.test(raw.replace('-', ''))
    ? Math.round(number * 100)
    : Math.round(number);
  return Math.max(0, cents);
}

function validDateOnly(value, fallback) {
  const text = String(value || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return fallback;
  const [year, month, day] = text.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return fallback;
  return text;
}

function formatMoney(cents) {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format((Number(cents) || 0) / 100);
}

function normalizeMerchant(value) {
  return fold(value).replace(/[^a-z0-9]+/g, ' ').trim();
}

export function normalizeExtraction(raw = {}, today = new Date().toISOString().slice(0, 10)) {
  const fallbackDate = validDateOnly(today, new Date().toISOString().slice(0, 10));
  const rawItems = Array.isArray(raw.items) ? raw.items : [];
  const items = rawItems
    .map((item) => {
      const quantityRaw = Number(String(item?.quantity ?? 1).replace(',', '.'));
      const quantity = Number.isFinite(quantityRaw) && quantityRaw > 0 ? quantityRaw : 1;
      const unitCents = toCents(item?.unitCents);
      let totalCents = toCents(item?.totalCents);
      if (!totalCents && unitCents) totalCents = Math.round(unitCents * quantity);
      return {
        name: cleanString(item?.name, 200),
        quantity,
        unitCents,
        totalCents,
      };
    })
    .filter((item) => item.name)
    .slice(0, 40);

  const confidenceFolded = fold(raw.confidence).replace('média', 'media');
  return {
    isReceipt: Boolean(raw.isReceipt),
    documentType: DOCUMENT_TYPES.includes(raw.documentType) ? raw.documentType : 'outro',
    merchant: cleanString(raw.merchant, 180),
    legalName: cleanString(raw.legalName, 220),
    cnpj: String(raw.cnpj || '').replace(/\D/g, ''),
    date: validDateOnly(raw.date, fallbackDate),
    time: cleanString(raw.time, 20),
    totalCents: toCents(raw.totalCents),
    discountCents: toCents(raw.discountCents),
    paymentMethod: canonicalFromList(raw.paymentMethod, RECEIPT_PAYMENT_METHODS),
    installments: Math.max(1, Math.trunc(Number(raw.installments) || 1)),
    category: canonicalFromList(raw.category, RECEIPT_CATEGORIES) || 'Outros',
    accessKey: (() => {
      const digits = String(raw.accessKey || '').replace(/\D/g, '');
      return digits.length === 44 ? digits : '';
    })(),
    items,
    confidence: CONFIDENCES.includes(confidenceFolded) ? confidenceFolded : 'media',
    notes: cleanString(raw.notes, 600),
  };
}

const RECEIPT_TOOL = {
  name: 'registrar_recibo',
  description: 'Registra os dados lidos de um documento de compra (cupom fiscal, NFC-e, NF-e, recibo, comprovante ou fatura).',
  input_schema: {
    type: 'object',
    properties: {
      isReceipt: { type: 'boolean', description: 'true somente se a imagem/PDF for um documento de compra legível.' },
      documentType: { type: 'string', enum: DOCUMENT_TYPES },
      merchant: { type: 'string', description: 'Nome fantasia ou nome visível do estabelecimento.' },
      legalName: { type: 'string', description: 'Razão social, se visível.' },
      cnpj: { type: 'string', description: 'Somente dígitos, sem pontuação.' },
      date: { type: 'string', description: 'Data da compra no formato AAAA-MM-DD.' },
      time: { type: 'string', description: 'Hora da compra, se visível.' },
      totalCents: { type: 'integer', description: 'Valor total pago, já com descontos, em centavos.' },
      discountCents: { type: 'integer', description: 'Desconto total em centavos, ou 0.' },
      paymentMethod: { type: 'string', enum: RECEIPT_PAYMENT_METHODS },
      installments: { type: 'integer', description: 'Número de parcelas, ou 1.' },
      category: { type: 'string', enum: RECEIPT_CATEGORIES },
      accessKey: { type: 'string', description: 'Chave de acesso de 44 dígitos, somente se legível completa.' },
      items: {
        type: 'array',
        maxItems: 40,
        items: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'Nome legível e expandido do item.' },
            quantity: { type: 'number' },
            unitCents: { type: 'integer', description: 'Preço unitário em centavos.' },
            totalCents: { type: 'integer', description: 'Total do item em centavos.' },
          },
          required: ['name', 'quantity', 'unitCents', 'totalCents'],
          additionalProperties: false,
        },
      },
      confidence: { type: 'string', enum: CONFIDENCES },
      notes: { type: 'string', description: 'Observações curtas sobre ambiguidades, sem inventar dados.' },
    },
    required: ['isReceipt', 'documentType', 'merchant', 'totalCents', 'category', 'confidence'],
    additionalProperties: false,
  },
};

function parseDataUrl(dataUrl) {
  const match = String(dataUrl || '').match(/^data:([^;,]+)?(;base64)?,(.*)$/s);
  if (!match) throw new Error('Arquivo inválido. Envie uma foto ou PDF do recibo.');
  const mediaType = String(match[1] || '').toLowerCase();
  const payload = match[3] || '';
  if (mediaType === 'application/pdf') {
    return {
      block: {
        type: 'document',
        source: { type: 'base64', media_type: 'application/pdf', data: payload },
      },
    };
  }
  if (IMAGE_TYPES.has(mediaType)) {
    return {
      block: {
        type: 'image',
        source: { type: 'base64', media_type: mediaType, data: payload },
      },
    };
  }
  throw new Error('Formato não suportado. Use JPG, PNG, WEBP, GIF ou PDF.');
}

export async function extractReceipt({ dataUrl, today, env = process.env, fetchImpl = globalThis.fetch } = {}) {
  const apiKey = String(env?.ANTHROPIC_API_KEY || '').trim();
  if (!apiKey) throw new Error('A leitura por IA não está configurada neste servidor.');
  if (typeof fetchImpl !== 'function') throw new Error('Não foi possível chamar o serviço de leitura.');
  const { block } = parseDataUrl(dataUrl);
  const fallbackDate = validDateOnly(today, new Date().toISOString().slice(0, 10));
  const currentYear = Number(fallbackDate.slice(0, 4)) || new Date().getFullYear();

  const system = [
    'Você lê documentos de compra brasileiros (cupom fiscal, NFC-e, NF-e, recibo, comprovante de pagamento e fatura).',
    'Responda somente usando a ferramenta registrar_recibo.',
    `Todos os valores monetários devem ser inteiros em centavos (R$ 12,34 = 1234). O total é o valor pago, já com descontos aplicados.`,
    `Datas devem ser ISO AAAA-MM-DD; se o ano não aparecer no documento, use ${currentYear}.`,
    `Categorias permitidas: ${RECEIPT_CATEGORIES.join(', ')}.`,
    `Formas de pagamento permitidas: ${RECEIPT_PAYMENT_METHODS.join(', ')}.`,
    'Liste no máximo 40 itens, com nomes legíveis expandindo abreviações comuns de cupom.',
    'Não invente números: se algo não estiver legível, use 0, campo vazio ou confiança baixa.',
    'Se a imagem/PDF não for um documento de compra, retorne isReceipt=false e não invente itens nem valores.',
  ].join(' ');

  const body = {
    model: String(env.RECEIPT_AI_MODEL || '').trim() || 'claude-sonnet-5-5',
    max_tokens: 4096,
    system,
    tools: [RECEIPT_TOOL],
    tool_choice: { type: 'tool', name: 'registrar_recibo' },
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Extraia os dados desta compra para conferência do usuário. Não invente o que não estiver legível.' },
          block,
        ],
      },
    ],
  };

  let response;
  try {
    response = await fetchImpl('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify(body),
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(60000) : undefined,
    });
  } catch (error) {
    throw new Error('Tempo limite ou falha de rede ao ler o recibo. Tente uma foto mais nítida.');
  }

  if (!response.ok) {
    let detail = '';
    try {
      const payload = await response.clone?.().json?.();
      detail = payload?.error?.message || payload?.message || '';
    } catch {
      try { detail = await response.text(); } catch { detail = ''; }
    }
    if (response.status === 401) throw new Error('Chave da Anthropic inválida (401). Confira ANTHROPIC_API_KEY no servidor.');
    throw new Error(`Falha ao ler o recibo (${response.status})${detail ? `: ${String(detail).slice(0, 220)}` : ''}.`);
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new Error('A leitura retornou uma resposta inválida. Tente novamente com uma foto mais nítida.');
  }
  const toolUse = (payload.content || []).find((item) => item.type === 'tool_use' && item.name === 'registrar_recibo');
  if (!toolUse?.input) throw new Error('A IA não conseguiu extrair os dados do documento. Tente uma foto mais nítida e bem enquadrada.');
  return normalizeExtraction(toolUse.input, fallbackDate);
}

function budgetData(item) {
  return item?.data && typeof item.data === 'object' ? item.data : (item || {});
}

export function analyzeReceipt(extraction, { transactions = [], budgets = [], today } = {}) {
  const insights = [];
  const ex = extraction || {};
  const todayText = validDateOnly(today, ex.date || new Date().toISOString().slice(0, 10));
  const month = String(ex.date || todayText).slice(0, 7);
  const merchantKey = normalizeMerchant(ex.merchant);

  if (!ex.isReceipt) {
    return [{
      tone: 'red',
      title: 'Não parece um recibo',
      text: 'A leitura não identificou um documento de compra. Confira a foto ou envie outro arquivo.',
    }];
  }

  if (ex.confidence === 'baixa') {
    insights.push({
      tone: 'amber',
      title: 'Leitura com confiança baixa',
      text: 'Confira especialmente estabelecimento, data e valor antes de salvar.',
    });
  }

  const duplicateByKey = ex.accessKey
    ? transactions.find((tx) => tx.receipt?.accessKey && tx.receipt.accessKey === ex.accessKey)
    : null;
  if (duplicateByKey) {
    insights.push({
      tone: 'red',
      title: 'Possível recibo duplicado',
      text: `Esta chave de acesso já está ligada ao lançamento “${duplicateByKey.title}”.`,
    });
  } else if (ex.merchant && ex.date && ex.totalCents) {
    const duplicate = transactions.find((tx) => {
      const otherMerchant = normalizeMerchant(tx.receipt?.merchant || tx.title);
      return Number(tx.amountCents) === Number(ex.totalCents)
        && String(tx.date || '').slice(0, 10) === String(ex.date).slice(0, 10)
        && otherMerchant
        && (otherMerchant === merchantKey || otherMerchant.includes(merchantKey) || merchantKey.includes(otherMerchant));
    });
    if (duplicate) {
      insights.push({
        tone: 'red',
        title: 'Possível recibo duplicado',
        text: `Já existe um lançamento de ${formatMoney(ex.totalCents)} neste estabelecimento em ${ex.date}.`,
      });
    }
  }

  const items = Array.isArray(ex.items) ? ex.items : [];
  if (items.length) {
    const itemsSum = items.reduce((sum, item) => sum + (Number(item.totalCents) || 0), 0);
    const expected = Number(ex.totalCents || 0) + Number(ex.discountCents || 0);
    const difference = Math.abs(itemsSum - expected);
    const tolerance = Math.max(100, Math.round(Number(ex.totalCents || 0) * 0.02));
    if (difference > tolerance) {
      insights.push({
        tone: 'amber',
        title: 'Itens não batem com o total',
        text: `A soma dos itens (${formatMoney(itemsSum)}) menos o desconto não fecha com o total de ${formatMoney(ex.totalCents)} — diferença de ${formatMoney(difference)}.`,
      });
    }
  }

  const categoryKey = fold(ex.category);
  const spentBefore = transactions
    .filter((tx) => tx.kind === 'pagamento'
      && String(tx.date || '').startsWith(month)
      && fold(tx.category) === categoryKey)
    .reduce((sum, tx) => sum + (Number(tx.amountCents) || 0), 0);
  const matchedBudgets = budgets.filter((item) => {
    const data = budgetData(item);
    return String(data.month || '') === month && fold(data.category) === categoryKey;
  });
  const budget = matchedBudgets.length
    ? matchedBudgets.reduce((sum, item) => sum + (Number(budgetData(item).limitCents) || 0), 0)
    : 0;

  if (budget > 0) {
    const projected = spentBefore + Number(ex.totalCents || 0);
    if (projected > budget) {
      insights.push({
        tone: 'red',
        title: `Orçamento de ${ex.category} estourado`,
        text: `Com esta compra, ${ex.category} passa de ${formatMoney(budget)} por ${formatMoney(projected - budget)} no mês.`,
      });
    } else if (projected / budget >= 0.8) {
      insights.push({
        tone: 'amber',
        title: `Orçamento de ${ex.category} quase estourado`,
        text: `Restarão ${formatMoney(budget - projected)} de ${formatMoney(budget)} neste mês.`,
      });
    } else {
      insights.push({
        tone: 'green',
        title: `Dentro do orçamento de ${ex.category}`,
        text: `Restarão ${formatMoney(budget - projected)} de ${formatMoney(budget)} após esta compra.`,
      });
    }
  } else if (ex.category) {
    insights.push({
      tone: 'gray',
      title: `Sem orçamento para ${ex.category}`,
      text: `Já foram gastos ${formatMoney(spentBefore)} em ${ex.category} neste mês.`,
    });
  }

  if (merchantKey) {
    const previous = transactions.filter((tx) => {
      const otherMerchant = normalizeMerchant(tx.receipt?.merchant || tx.title);
      return otherMerchant && (otherMerchant === merchantKey || otherMerchant.includes(merchantKey) || merchantKey.includes(otherMerchant));
    });
    if (previous.length >= 2) {
      const average = previous.reduce((sum, tx) => sum + (Number(tx.amountCents) || 0), 0) / previous.length;
      if (average > 0 && Number(ex.totalCents) > average * 1.3) {
        insights.push({
          tone: 'amber',
          title: 'Acima da média neste estabelecimento',
          text: `Suas compras anteriores aqui tiveram média de ${formatMoney(Math.round(average))}; esta é de ${formatMoney(ex.totalCents)}.`,
        });
      }
    }
  }

  const installments = Math.trunc(Number(ex.installments) || 1);
  if (installments > 1 && ex.totalCents) {
    insights.push({
      tone: 'blue',
      title: `Parcelado em ${installments}×`,
      text: `Cerca de ${formatMoney(Math.round(Number(ex.totalCents) / installments))} por mês.`,
    });
  }

  return insights;
}
