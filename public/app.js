const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const state = {
  token: localStorage.getItem('hoje_token') || '',
  user: null,
  workspaces: [],
  workspaceId: localStorage.getItem('hoje_workspace') || '',
  pendencies: [],
  transactions: [],
  activities: [],
  documents: [],
  missingDocuments: [],
  records: [],
  notifications: [],
  financeDash: null,
  businessDash: null,
  lifeDash: null,
  recordEditing: null,
  lastInvestment: null,
  showAllTransactions: false,
  receiptFile: null,
  receipt: null,
  summary: null,
  filter: 'todas',
  search: '',
  authMode: 'register',
  selectedId: '',
  outbox: JSON.parse(localStorage.getItem('hoje_outbox') || '[]'),
};

const STATUS_LABELS = {
  nova: 'Nova',
  agendada: 'Agendada',
  em_andamento: 'Em andamento',
  aguardando: 'Aguardando',
  concluida: 'Concluída',
  cancelada: 'Cancelada',
};
const DIRECTION_LABELS = {
  nenhum: 'Sem valor',
  pagar: 'A pagar',
  receber: 'A receber',
  reembolsar: 'Reembolso',
  ratear: 'Rateio',
};
const TYPE_LABELS = { casa: 'Casa/família', negocio: 'Negócio', grupo: 'Grupo/evento' };

const TEMPLATES = {
  conta: {
    title: 'Pagar conta',
    category: 'Casa',
    direction: 'pagar',
    dueOffset: 7,
    checklist: [{ text: 'Guardar comprovante', isDocument: true }],
  },
  cobrar: {
    title: 'Cobrar cliente',
    category: 'Negócio',
    direction: 'receber',
    waitingFor: 'Cliente',
    dueOffset: 0,
    checklist: [{ text: 'Enviar chave Pix', done: false }, { text: 'Registrar promessa de pagamento', done: false }],
  },
  documento: {
    title: 'Pedir documento',
    category: 'Documentos',
    direction: 'nenhum',
    waitingFor: 'Pessoa',
    dueOffset: 2,
    checklist: [{ text: 'Documento solicitado', done: false, isDocument: true }],
  },
  racha: {
    title: 'Rachar despesa',
    category: 'Compartilhado',
    direction: 'ratear',
    dueOffset: 0,
    checklist: [{ text: 'Enviar resumo no grupo', done: false }],
  },
  casa: {
    title: 'Tarefa da casa',
    category: 'Casa',
    direction: 'nenhum',
    recurrence: 'semanal',
    dueOffset: 0,
    checklist: [],
  },
  estoque: {
    title: 'Repor item',
    category: 'Estoque',
    direction: 'pagar',
    dueOffset: 3,
    checklist: [{ text: 'Conferir quantidade atual', done: false }],
  },
};

const F = (key, label, type = 'text', extra = {}) => ({ key, label, type, ...extra });
const OPT = (values) => values.map((value) => ({ value, label: value }));

const MODULES = [
  // Finanças
  { kind: 'account', section: 'financas', title: 'Contas e carteiras', desc: 'Saldo por banco, carteira digital ou dinheiro.', fields: [F('name', 'Nome'), F('institution', 'Banco/instituição'), F('type', 'Tipo', 'select', { options: OPT(['Corrente', 'Poupança', 'Carteira digital', 'Dinheiro', 'Cartão', 'Outro']) }), F('balanceCents', 'Saldo atual (R$)', 'money'), F('notes', 'Observações', 'textarea', { wide: true })] },
  { kind: 'budget', section: 'financas', title: 'Orçamentos mensais', desc: 'Limite por categoria no mês.', fields: [F('month', 'Mês', 'month'), F('category', 'Categoria'), F('group', 'Grupo', 'select', { options: OPT(['Essencial', 'Estilo de vida', 'Futuro', 'Outro']) }), F('limitCents', 'Limite (R$)', 'money')] },
  { kind: 'goal', section: 'financas', title: 'Metas e caixinhas', desc: 'Reserva de emergência e objetivos com data.', fields: [F('title', 'Nome da meta'), F('targetType', 'Tipo', 'select', { options: OPT(['Reserva de emergência', 'Viagem', 'Veículo', 'Imóvel', 'Educação', 'Outro']) }), F('targetCents', 'Objetivo (R$)', 'money'), F('currentCents', 'Já guardado (R$)', 'money'), F('monthlyCents', 'Aporte sugerido/mês (R$)', 'money'), F('deadline', 'Data alvo', 'date'), F('status', 'Status', 'select', { options: OPT(['em andamento', 'pausada', 'concluida']) }), F('notes', 'Observações', 'textarea', { wide: true })] },
  { kind: 'debt', section: 'financas', title: 'Dívidas', desc: 'Saldo, juros ao mês e pagamento mínimo.', fields: [F('name', 'Nome'), F('type', 'Tipo', 'select', { options: OPT(['Cartão rotativo', 'Cartão parcelado', 'Empréstimo', 'Financiamento', 'Consignado', 'Cheque especial', 'Outro']) }), F('balanceCents', 'Saldo (R$)', 'money'), F('aprPercent', 'Juros % a.m.', 'number'), F('minPaymentCents', 'Pagamento mínimo (R$)', 'money'), F('dueDate', 'Vencimento', 'date'), F('installmentsLeft', 'Parcelas restantes', 'number'), F('status', 'Status', 'select', { options: OPT(['ativa', 'renegociando', 'paga']) })] },
  { kind: 'card', section: 'financas', title: 'Cartões', desc: 'Limite, fechamento e vencimento.', fields: [F('name', 'Nome'), F('issuer', 'Banco'), F('limitCents', 'Limite (R$)', 'money'), F('closingDay', 'Fecha dia', 'number'), F('dueDay', 'Vence dia', 'number'), F('notes', 'Observações', 'textarea', { wide: true })] },
  { kind: 'subscription', section: 'financas', title: 'Assinaturas', desc: 'Streaming, apps e clubes que saem todo mês.', fields: [F('name', 'Nome'), F('amountCents', 'Valor/mês (R$)', 'money'), F('billingDay', 'Dia de cobrança', 'number'), F('category', 'Categoria'), F('status', 'Status', 'select', { options: OPT(['ativa', 'pausada', 'cancelada']) }), F('notes', 'Observações', 'textarea', { wide: true })] },
  { kind: 'wishlist', section: 'financas', title: 'Lista de espera 48h', desc: 'Desejo em quarentena antes de virar compra.', fields: [F('title', 'Item desejado'), F('priceCents', 'Preço (R$)', 'money'), F('reason', 'Por que quero?', 'textarea', { wide: true }), F('status', 'Status', 'select', { options: OPT(['esperando_48h', 'aprovada', 'descartada']) }), F('notes', 'Observações', 'textarea', { wide: true })] },
  { kind: 'utility_bill', section: 'financas', title: 'Contas essenciais', desc: 'Energia, água e gás com histórico e contestação.', fields: [F('utility', 'Utilidade', 'select', { options: OPT(['Energia', 'Água', 'Gás', 'Internet', 'Telefone']) }), F('amountCents', 'Valor (R$)', 'money'), F('billDate', 'Data da fatura', 'date'), F('dueDate', 'Vencimento', 'date'), F('meterReading', 'Leitura/medidor', 'number'), F('protocol', 'Protocolo'), F('status', 'Status', 'select', { options: OPT(['pendente', 'paga', 'contestada', 'vencida']) })] },

  // Casa
  { kind: 'shopping_item', section: 'casa', title: 'Lista de compras', desc: 'O que falta comprar nesta semana.', fields: [F('name', 'Item'), F('quantity', 'Qtd.', 'number'), F('unitPriceCents', 'Preço unit. (R$)', 'money'), F('category', 'Categoria'), F('store', 'Mercado/loja'), F('expiryDate', 'Validade', 'date'), F('status', 'Status', 'select', { options: OPT(['pendente', 'comprado']) })] },
  { kind: 'pantry_item', section: 'casa', title: 'Despensa', desc: 'Quantidade, validade e ponto de reposição.', fields: [F('name', 'Item'), F('quantity', 'Quantidade', 'number'), F('unit', 'Unidade'), F('minQty', 'Mínimo', 'number'), F('expiryDate', 'Validade', 'date'), F('location', 'Onde fica')] },
  { kind: 'household_task', section: 'casa', title: 'Tarefas e áreas da casa', desc: 'Responsável por área, sem virar gerente oficial.', fields: [F('title', 'Tarefa'), F('area', 'Área'), F('responsibleName', 'Responsável'), F('recurrence', 'Repete', 'select', { options: OPT(['nenhuma', 'diaria', 'semanal', 'mensal']) }), F('nextDate', 'Próxima data', 'date'), F('status', 'Status', 'select', { options: OPT(['pendente', 'concluida']) })] },
  { kind: 'maintenance', section: 'casa', title: 'Manutenção da casa', desc: 'Pedido, orçamento, aprovação e histórico.', fields: [F('title', 'Serviço'), F('property', 'Imóvel/local'), F('status', 'Status', 'select', { options: OPT(['solicitada', 'orcamento', 'aprovada', 'em_execucao', 'concluida']) }), F('estimatedCents', 'Orçamento (R$)', 'money'), F('responsibleName', 'Responsável'), F('nextDate', 'Próxima data', 'date'), F('notes', 'Descrição/fotos/link', 'textarea', { wide: true })] },
  { kind: 'pet', section: 'casa', title: 'Pets', desc: 'Perfil, veterinário e vacinas.', fields: [F('name', 'Nome'), F('species', 'Espécie'), F('breed', 'Raça'), F('birthDate', 'Nascimento', 'date'), F('weightKg', 'Peso (kg)', 'number'), F('vetName', 'Veterinário'), F('notes', 'Observações', 'textarea', { wide: true })] },
  { kind: 'pet_care', section: 'casa', title: 'Cuidados do pet', desc: 'Vacina, remédio, consulta e exames.', fields: [F('title', 'Cuidado'), F('petId', 'Pet', 'select', { optionsFrom: 'pet' }), F('type', 'Tipo', 'select', { options: OPT(['Vacina', 'Medicamento', 'Consulta', 'Exame', 'Vermífugo', 'Outro']) }), F('dueDate', 'Data', 'date'), F('costCents', 'Custo (R$)', 'money'), F('status', 'Status', 'select', { options: OPT(['pendente', 'concluido']) }), F('notes', 'Observações', 'textarea', { wide: true })] },

  // Negócio
  { kind: 'client', section: 'negocio', title: 'Clientes', desc: 'Base leve de clientes e contatos.', fields: [F('name', 'Nome'), F('type', 'Tipo', 'select', { options: OPT(['Pessoa', 'Empresa']) }), F('phone', 'WhatsApp'), F('email', 'E-mail'), F('document', 'CPF/CNPJ'), F('address', 'Endereço'), F('source', 'Origem'), F('notes', 'Observações', 'textarea', { wide: true })] },
  { kind: 'supplier', section: 'negocio', title: 'Fornecedores', desc: 'Contato e condição de pagamento.', fields: [F('name', 'Nome'), F('category', 'Categoria'), F('phone', 'Telefone'), F('email', 'E-mail'), F('paymentTerms', 'Prazo/condição'), F('notes', 'Observações', 'textarea', { wide: true })] },
  { kind: 'opportunity', section: 'negocio', title: 'Oportunidades', desc: 'Pipeline com próximo follow-up.', fields: [F('title', 'Oportunidade'), F('clientId', 'Cliente', 'select', { optionsFrom: 'client' }), F('clientName', 'Cliente (texto)'), F('stage', 'Etapa', 'select', { options: OPT(['novo', 'qualificado', 'orcamento_enviado', 'follow_up', 'aceito', 'perdido']) }), F('valueCents', 'Valor (R$)', 'money'), F('probability', 'Probabilidade %', 'number'), F('nextFollowUp', 'Próximo follow-up', 'date'), F('ownerName', 'Responsável'), F('notes', 'Observações', 'textarea', { wide: true })] },
  { kind: 'quote', section: 'negocio', title: 'Orçamentos', desc: 'Itens, validade e conversão em recebível.', fields: [F('title', 'Título'), F('clientId', 'Cliente', 'select', { optionsFrom: 'client' }), F('clientName', 'Cliente (texto)'), F('validUntil', 'Válido até', 'date'), F('status', 'Status', 'select', { options: OPT(['rascunho', 'enviada', 'aprovada', 'recusada']) }), F('taxPercent', 'Imposto %', 'number'), F('discountCents', 'Desconto (R$)', 'money'), F('itemsText', 'Itens — um por linha: descrição | qtd | preço em R$', 'textarea', { wide: true, placeholder: 'Serviço | 2 | 150,00' }), F('notes', 'Observações', 'textarea', { wide: true })] },
  { kind: 'product', section: 'negocio', title: 'Produtos e estoque', desc: 'Custo, preço, mínimo e validade.', fields: [F('name', 'Produto'), F('sku', 'SKU/código'), F('category', 'Categoria'), F('costCents', 'Custo (R$)', 'money'), F('priceCents', 'Preço (R$)', 'money'), F('stockQty', 'Estoque', 'number'), F('minQty', 'Estoque mínimo', 'number'), F('unit', 'Unidade'), F('expiryDate', 'Validade', 'date'), F('location', 'Local')] },
  { kind: 'order', section: 'negocio', title: 'Pedidos e vendas', desc: 'Pedido baixa estoque e vira histórico.', fields: [F('title', 'Pedido'), F('clientId', 'Cliente', 'select', { optionsFrom: 'client' }), F('clientName', 'Cliente (texto)'), F('productId', 'Produto', 'select', { optionsFrom: 'product' }), F('quantity', 'Quantidade', 'number'), F('channel', 'Canal', 'select', { options: OPT(['WhatsApp', 'Loja', 'Online', 'Marketplace', 'Presencial']) }), F('status', 'Status', 'select', { options: OPT(['novo', 'em_preparo', 'pronto', 'entregue', 'cancelado']) }), F('totalCents', 'Total (R$)', 'money'), F('paymentMethod', 'Pagamento'), F('dueDate', 'Data', 'date'), F('notes', 'Observações', 'textarea', { wide: true })] },
  { kind: 'employee', section: 'negocio', title: 'Equipe', desc: 'Pessoas, função e hora trabalhada.', fields: [F('name', 'Nome'), F('role', 'Função'), F('phone', 'Telefone'), F('email', 'E-mail'), F('hourlyCents', 'Hora (R$)', 'money'), F('startDate', 'Admissão', 'date'), F('status', 'Status', 'select', { options: OPT(['ativo', 'ferias', 'afastado', 'desligado']) })] },
  { kind: 'shift', section: 'negocio', title: 'Escalas', desc: 'Turnos por pessoa e dia.', fields: [F('employeeId', 'Pessoa', 'select', { optionsFrom: 'employee' }), F('employeeName', 'Nome (texto)'), F('date', 'Data', 'date'), F('startTime', 'Início', 'time'), F('endTime', 'Fim', 'time'), F('area', 'Área/função')] },
  { kind: 'time_entry', section: 'negocio', title: 'Banco de horas', desc: 'Minutos trabalhados e extras.', fields: [F('employeeId', 'Pessoa', 'select', { optionsFrom: 'employee' }), F('employeeName', 'Nome (texto)'), F('date', 'Data', 'date'), F('workedMinutes', 'Trabalhados (min)', 'number'), F('extraMinutes', 'Extras (min)', 'number'), F('notes', 'Observações', 'textarea', { wide: true })] },
  { kind: 'epi_item', section: 'negocio', title: 'Uniformes e EPIs', desc: 'Entrega e devolução por pessoa.', fields: [F('employeeName', 'Pessoa'), F('item', 'Item'), F('deliveredDate', 'Entregue em', 'date'), F('returnDate', 'Devolver/validade', 'date'), F('status', 'Status', 'select', { options: OPT(['entregue', 'pendente', 'devolvido']) })] },

  // Vida
  { kind: 'event', section: 'vida', title: 'Eventos e viagens', desc: 'Data, orçamento e convidados.', fields: [F('title', 'Nome'), F('type', 'Tipo', 'select', { options: OPT(['Festa', 'Viagem', 'Aniversário', 'Casamento', 'Outro']) }), F('date', 'Data', 'date'), F('location', 'Local'), F('expectedGuests', 'Convidados previstos', 'number'), F('budgetCents', 'Orçamento (R$)', 'money'), F('notes', 'Observações', 'textarea', { wide: true })] },
  { kind: 'guest', section: 'vida', title: 'Convidados / RSVP', desc: 'Confirmação, acompanhantes e restrições.', fields: [F('name', 'Convidado'), F('eventId', 'Evento/viagem', 'select', { optionsFrom: 'event' }), F('companions', 'Acompanhantes', 'number'), F('rsvp', 'Resposta', 'select', { options: OPT(['pendente', 'confirmado', 'recusou', 'faltou']) }), F('phone', 'WhatsApp'), F('dietary', 'Restrições alimentares')] },
  { kind: 'itinerary_item', section: 'vida', title: 'Roteiro', desc: 'Dia a dia de viagem ou evento.', fields: [F('title', 'Item'), F('eventId', 'Evento/viagem', 'select', { optionsFrom: 'event' }), F('date', 'Data', 'date'), F('startTime', 'Horário', 'time'), F('location', 'Local'), F('notes', 'Observações', 'textarea', { wide: true })] },
  { kind: 'study_subject', section: 'vida', title: 'Matérias e foco', desc: 'Alvo de prova e horas semanais.', fields: [F('name', 'Matéria/tema'), F('examTarget', 'Prova/objetivo'), F('priority', 'Prioridade', 'select', { options: OPT(['alta', 'media', 'baixa']) }), F('hoursGoalWeek', 'Meta h/semana', 'number'), F('notes', 'Observações', 'textarea', { wide: true })] },
  { kind: 'study_session', section: 'vida', title: 'Sessões de estudo', desc: 'Planejado, feito ou reagendado sem culpa.', fields: [F('subjectId', 'Matéria', 'select', { optionsFrom: 'study_subject' }), F('subjectName', 'Matéria (texto)'), F('plannedDate', 'Data planejada', 'date'), F('minutesPlanned', 'Planejado (min)', 'number'), F('minutesDone', 'Feito (min)', 'number'), F('topics', 'Tópicos', 'textarea', { wide: true }), F('questionsDone', 'Questões feitas', 'number'), F('correctAnswers', 'Acertos', 'number'), F('status', 'Status', 'select', { options: OPT(['planejado', 'feito', 'reagendado', 'perdido']) })] },
  { kind: 'book', section: 'vida', title: 'Livros e cursos', desc: 'Progresso de leitura/estudo.', fields: [F('title', 'Título'), F('author', 'Autor'), F('pagesTotal', 'Páginas totais', 'number'), F('pagesRead', 'Páginas lidas', 'number'), F('status', 'Status', 'select', { options: OPT(['lendo', 'pausado', 'concluido']) }), F('rating', 'Nota (0-5)', 'number')] },
  { kind: 'workout_session', section: 'vida', title: 'Treinos e corrida', desc: 'Carga, tempo, distância e evolução.', fields: [F('title', 'Treino'), F('date', 'Data', 'date'), F('type', 'Tipo', 'select', { options: OPT(['Musculação', 'Corrida', 'Caminhada', 'Outro']) }), F('durationMinutes', 'Duração (min)', 'number'), F('distanceKm', 'Distância (km)', 'number'), F('calories', 'Calorias', 'number'), F('exercises', 'Exercícios/cargas', 'textarea', { wide: true })] },
  { kind: 'body_measure', section: 'vida', title: 'Medidas corporais', desc: 'Peso e medidas ao longo do tempo.', fields: [F('label', 'Rótulo'), F('date', 'Data', 'date'), F('weightKg', 'Peso (kg)', 'number'), F('waistCm', 'Cintura (cm)', 'number'), F('chestCm', 'Peito (cm)', 'number'), F('armCm', 'Braço (cm)', 'number'), F('notes', 'Observações', 'textarea', { wide: true })] },
  { kind: 'habit', section: 'vida', title: 'Hábitos', desc: 'Água, leitura, treino e rotina.', fields: [F('name', 'Hábito'), F('targetWeekly', 'Meta/semana', 'number'), F('active', 'Ativo', 'checkbox'), F('notes', 'Observações', 'textarea', { wide: true })] },
  { kind: 'habit_entry', section: 'vida', title: 'Check-ins de hábito', desc: 'Um registro rápido por dia.', fields: [F('habitId', 'Hábito', 'select', { optionsFrom: 'habit' }), F('habitName', 'Hábito (texto)'), F('date', 'Data', 'date'), F('done', 'Feito', 'checkbox'), F('value', 'Valor/quantidade', 'number'), F('notes', 'Observações', 'textarea', { wide: true })] },
  { kind: 'decision', section: 'vida', title: 'Decisões comparadas', desc: 'Opções com preço, prós, contras e nota.', fields: [F('title', 'Decisão'), F('question', 'Pergunta', 'textarea', { wide: true }), F('deadline', 'Decidir até', 'date'), F('status', 'Status', 'select', { options: OPT(['comparando', 'decidido', 'adiado']) }), F('chosen', 'Escolhido')] },
  { kind: 'decision_option', section: 'vida', title: 'Opções da decisão', desc: 'Uma linha por alternativa.', fields: [F('name', 'Opção'), F('decisionId', 'Decisão', 'select', { optionsFrom: 'decision' }), F('priceCents', 'Preço (R$)', 'money'), F('score', 'Nota (0-10)', 'number'), F('pros', 'Prós', 'textarea', { wide: true }), F('cons', 'Contras', 'textarea', { wide: true }), F('specs', 'Especificações', 'textarea', { wide: true })] },

  // Documentos
  { kind: 'document', section: 'documentos', title: 'Documentos guardados', desc: 'Contratos, comprovantes, impostos e validades.', fields: [F('title', 'Título'), F('category', 'Categoria'), F('holder', 'Titular'), F('expiresAt', 'Validade', 'date'), F('location', 'Onde está'), F('fileName', 'Nome do arquivo'), F('fileUrl', 'Link do arquivo'), F('fileDataUrl', 'Enviar arquivo (foto/PDF)', 'file', { wide: true }), F('notes', 'Observações', 'textarea', { wide: true })] },
];

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function formatMoney(cents) {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format((Number(cents) || 0) / 100);
}

function parseMoney(value) {
  if (value === null || value === undefined || value === '') return 0;
  if (typeof value === 'number') return Math.round(value * 100);
  const raw = String(value).replace(/[R$\s]/g, '');
  if (!raw) return 0;
  const normalized = raw.includes(',') ? raw.replaceAll('.', '').replace(',', '.') : raw;
  const number = Number(normalized);
  return Number.isFinite(number) ? Math.round(number * 100) : 0;
}

function todayLocal(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function dateOnly(value) {
  return value ? String(value).slice(0, 10) : '';
}

function parseDateOnly(value) {
  const text = dateOnly(value);
  return text ? new Date(`${text}T12:00:00`) : null;
}

function addDays(value, days) {
  const date = parseDateOnly(value) || new Date();
  date.setDate(date.getDate() + days);
  return todayLocal(date);
}

function daysBetween(start, end) {
  const a = parseDateOnly(start);
  const b = parseDateOnly(end);
  if (!a || !b) return 0;
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}

function isActive(pendency) {
  return !['concluida', 'cancelada'].includes(pendency.status);
}

function isOverdue(pendency) {
  return isActive(pendency) && pendency.dueAt && dateOnly(pendency.dueAt) < todayLocal();
}

function waitingDays(pendency) {
  const since = pendency.waitingSince || pendency.updatedAt || pendency.createdAt;
  return Math.max(0, daysBetween(dateOnly(since), todayLocal()));
}

function formatDate(value) {
  const date = parseDateOnly(value);
  if (!date) return 'sem prazo';
  return new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short' }).format(date);
}

function relativeDue(pendency) {
  if (!pendency.dueAt) return 'sem prazo';
  const diff = daysBetween(todayLocal(), pendency.dueAt);
  if (diff < 0) return `há ${Math.abs(diff)}d`;
  if (diff === 0) return 'hoje';
  if (diff === 1) return 'amanhã';
  return `em ${diff}d`;
}

function ballLabel(pendency) {
  if (pendency.status === 'aguardando') return pendency.waitingFor || 'terceiro';
  return pendency.responsibleName || pendency.responsibleEmail || 'você';
}

function toast(message, duration = 3200) {
  const element = $('#toast');
  element.textContent = message;
  element.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => element.classList.remove('show'), duration);
}

function setToken(token) {
  state.token = token || '';
  if (token) {
    localStorage.setItem('hoje_token', token);
    document.cookie = `hoje_token=${encodeURIComponent(token)}; path=/; max-age=${60 * 60 * 24 * 30}; SameSite=Lax`;
  } else {
    localStorage.removeItem('hoje_token');
    document.cookie = 'hoje_token=; path=/; max-age=0; SameSite=Lax';
  }
}

async function api(path, options = {}) {
  let response;
  try {
    response = await fetch(path, {
      ...options,
      headers: {
        ...(options.body ? { 'content-type': 'application/json' } : {}),
        ...(state.token ? { authorization: `Bearer ${state.token}` } : {}),
        ...(options.headers || {}),
      },
    });
  } catch {
    const error = new Error('Sem conexão com o servidor. A captura ficará na fila deste aparelho.');
    error.offline = true;
    throw error;
  }
  const text = await response.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch { data = { error: text }; }
  if (!response.ok) {
    const error = new Error(data.error || `Erro ${response.status}`);
    error.status = response.status;
    throw error;
  }
  return data;
}

function currentWorkspace() {
  return state.workspaces.find((item) => item.id === state.workspaceId) || null;
}

function recordsOf(kind) {
  return state.records.filter((item) => item.kind === kind);
}

function recordById(id) {
  return state.records.find((item) => item.id === id) || null;
}

function moduleByKind(kind) {
  return MODULES.find((item) => item.kind === kind) || null;
}

function parsePercent(value) {
  if (value === null || value === undefined || value === '') return 0;
  if (typeof value === 'number') return value;
  return Number(String(value).replace(/\s/g, '').replace(',', '.')) || 0;
}

function quoteTotalCentsClient(data = {}) {
  if (Number(data.totalCents) > 0) return Number(data.totalCents);
  let total = 0;
  for (const line of String(data.itemsText || '').split('\n')) {
    const parts = line.split('|').map((part) => part.trim());
    if (parts.length < 3) continue;
    total += Math.round((Number(parts[1].replace(',', '.')) || 0) * parseMoney(parts[2]));
  }
  return Math.max(0, total - (Number(data.discountCents) || 0));
}

function showView(name) {
  $$('.view').forEach((view) => view.classList.toggle('active-view', view.id === `view-${name}`));
  $$('.nav-btn[data-view]').forEach((button) => button.classList.toggle('active', button.dataset.view === name));
  closeDialog('moreModal');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function openDialog(id) {
  const dialog = document.getElementById(id);
  if (dialog && !dialog.open) dialog.showModal();
}

function closeDialog(id) {
  const dialog = document.getElementById(id);
  if (dialog?.open) dialog.close();
}

function statusBadge(pendency) {
  if (isOverdue(pendency)) return `<span class="badge red">Atrasada · ${relativeDue(pendency)}</span>`;
  if (pendency.status === 'aguardando') return `<span class="badge blue">Aguardando ${escapeHtml(ballLabel(pendency))}</span>`;
  if (pendency.dueAt && dateOnly(pendency.dueAt) === todayLocal() && isActive(pendency)) return '<span class="badge amber">Vence hoje</span>';
  return `<span class="badge gray">${escapeHtml(STATUS_LABELS[pendency.status] || pendency.status)}</span>`;
}

function pendencyCard(pendency, { archive = false } = {}) {
  const checklist = pendency.checklist || [];
  const done = checklist.filter((item) => item.done).length;
  const money = pendency.amountCents
    ? `<span class="amount">${formatMoney(pendency.amountCents)}</span>`
    : '';
  const badges = [
    statusBadge(pendency),
    pendency.direction !== 'nenhum' ? `<span class="badge ${pendency.direction === 'receber' ? 'blue' : 'amber'}">${escapeHtml(DIRECTION_LABELS[pendency.direction])}</span>` : '',
    pendency.category ? `<span class="badge gray">${escapeHtml(pendency.category)}</span>` : '',
    pendency.recurrence && pendency.recurrence !== 'nenhuma' ? '<span class="badge gray">Recorrente</span>' : '',
  ].join('');
  return `
    <article class="pendency-card" data-open="${pendency.id}" tabindex="0" role="button" aria-label="Abrir ${escapeHtml(pendency.title)}">
      <div class="pendency-main">
        <div>
          <h4>${escapeHtml(pendency.title)}</h4>
          <p class="muted">${escapeHtml(pendency.status === 'aguardando' ? `Esperando: ${ballLabel(pendency)}` : `Responsável: ${ballLabel(pendency)}`)} · ${formatDate(pendency.dueAt)}${checklist.length ? ` · checklist ${done}/${checklist.length}` : ''}</p>
          <div class="pendency-meta">${badges}</div>
        </div>
        <div>${money}${archive ? `<div class="button-row"><button class="ghost-btn" data-restore="${pendency.id}" type="button">Reabrir</button></div>` : ''}</div>
      </div>
    </article>`;
}

function matchesFilter(pendency) {
  const query = state.search.trim().toLowerCase();
  if (query) {
    const haystack = [pendency.title, pendency.notes, pendency.category, pendency.waitingFor, pendency.responsibleName].join(' ').toLowerCase();
    if (!haystack.includes(query)) return false;
  }
  const today = todayLocal();
  switch (state.filter) {
    case 'atrasadas': return isOverdue(pendency);
    case 'hoje': return isActive(pendency) && dateOnly(pendency.dueAt) === today;
    case 'aguardando': return pendency.status === 'aguardando';
    case 'dinheiro': return isActive(pendency) && pendency.direction !== 'nenhum';
    case 'proximas': return isActive(pendency) && pendency.dueAt && pendency.dueAt >= today && pendency.dueAt <= addDays(today, 7);
    default: return isActive(pendency);
  }
}

function renderMetrics() {
  const summary = state.summary || {};
  $('#todayHeading').textContent = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
  const summaryText = summary.overdueCount
    ? `${summary.overdueCount} pendência(s) atrasada(s), ${summary.dueTodayCount} vencendo hoje e ${summary.waitingCount} esperando alguém.`
    : summary.dueTodayCount
      ? `${summary.dueTodayCount} pendência(s) vencem hoje e ${summary.waitingCount} estão aguardando terceiros.`
      : 'Nenhum atraso por aqui. Use a captura rápida para tirar qualquer coisa da cabeça.';
  $('#todaySummary').textContent = summaryText;
  $('#metrics').innerHTML = `
    <div class="metric-card danger"><span class="metric-label">Atrasadas</span><strong>${summary.overdueCount || 0}</strong><span>${formatMoney(summary.payableOverdueCents || 0)} a pagar vencido</span></div>
    <div class="metric-card warning"><span class="metric-label">Vence hoje</span><strong>${summary.dueTodayCount || 0}</strong><span>pendências pedindo ação</span></div>
    <div class="metric-card info"><span class="metric-label">Aguardando</span><strong>${summary.waitingCount || 0}</strong><span>${summary.longWaitingCount || 0} sem resposta há 3+ dias</span></div>
    <div class="metric-card"><span class="metric-label">A receber atrasado</span><strong>${formatMoney(summary.receivableOverdueCents || 0)}</strong><span>considere um lembrete educado</span></div>`;
  $('#waitingCount').textContent = summary.waitingCount || 0;
}

function renderWaitingAndActivity() {
  const waiting = state.pendencies
    .filter((item) => item.status === 'aguardando')
    .sort((a, b) => waitingDays(b) - waitingDays(a))
    .slice(0, 6);
  $('#waitingList').innerHTML = waiting.length ? waiting.map((item) => `
    <div class="mini-item" data-open="${item.id}">
      <div><strong>${escapeHtml(item.title)}</strong><div class="muted">Com ${escapeHtml(ballLabel(item))} · ${waitingDays(item)}d esperando · ${formatDate(item.dueAt)}</div></div>
      ${waitingDays(item) >= 3 ? '<span class="badge amber">Cobrar?</span>' : '<span class="badge blue">Na espera</span>'}
    </div>`).join('') : '<div class="empty-state">Nada esperando alguém agora.</div>';

  $('#activityList').innerHTML = state.activities.length ? state.activities.slice(0, 6).map((item) => `
    <div class="activity-row"><div><strong>${escapeHtml(item.userName)}</strong> <span class="muted">${escapeHtml(item.details || item.action)}</span></div><span class="muted">${new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(item.createdAt))}</span></div>`).join('') : '<div class="empty-state">O histórico aparece aqui quando algo acontecer.</div>';
}

function renderPendencies() {
  const active = state.pendencies.filter(matchesFilter);
  $('#pendencyList').innerHTML = active.length
    ? active.map((item) => pendencyCard(item)).join('')
    : `<div class="empty-state">Nenhuma pendência neste filtro.<br><button class="secondary-btn open-capture" type="button" style="margin-top:12px">Capturar agora</button></div>`;
  bindOpenCaptureButtons();
  const archived = state.pendencies.filter((item) => !isActive(item));
  $('#archiveList').innerHTML = archived.length
    ? archived.map((item) => pendencyCard(item, { archive: true })).join('')
    : '<div class="empty-state">Nenhum item arquivado ainda.</div>';
}

function renderMoney() {
  const summary = state.summary || {};
  const today = todayLocal();
  $('#moneyMetrics').innerHTML = `
    <div class="metric-card warning"><span class="metric-label">Comprometido em 7 dias</span><strong>${formatMoney(summary.payableNext7Cents || 0)}</strong><span>contas e reembolsos próximos</span></div>
    <div class="metric-card danger"><span class="metric-label">A pagar atrasado</span><strong>${formatMoney(summary.payableOverdueCents || 0)}</strong><span>prioridade de hoje</span></div>
    <div class="metric-card info"><span class="metric-label">A receber atrasado</span><strong>${formatMoney(summary.receivableOverdueCents || 0)}</strong><span>dinheiro que está na rua</span></div>
    <div class="metric-card"><span class="metric-label">Já movimentado</span><strong>${formatMoney(summary.receivedCents || 0)}</strong><span>recebido · ${formatMoney(summary.paidCents || 0)} pago</span></div>`;

  const payable = state.pendencies.filter((item) => isActive(item) && ['pagar', 'reembolsar', 'ratear'].includes(item.direction));
  const receivable = state.pendencies.filter((item) => isActive(item) && item.direction === 'receber');
  const renderMini = (items, empty) => items.length ? items.map((item) => `
    <div class="mini-item" data-open="${item.id}">
      <div><strong>${escapeHtml(item.title)}</strong><div class="muted">${formatDate(item.dueAt)} · ${relativeDue(item)} · ${escapeHtml(ballLabel(item))}</div></div>
      <span class="amount">${formatMoney(item.amountCents)}</span>
    </div>`).join('') : `<div class="empty-state">${empty}</div>`;
  $('#payableList').innerHTML = renderMini(payable, 'Nada a pagar por aqui.');
  $('#receivableList').innerHTML = renderMini(receivable, 'Nada a receber por aqui.');
  const txCount = $('#transactionCount');
  if (txCount) txCount.textContent = state.transactions.length;
  const showAllBtn = $('#showAllTransactionsBtn');
  if (showAllBtn) {
    showAllBtn.hidden = state.transactions.length <= 12;
    showAllBtn.textContent = state.showAllTransactions ? 'Mostrar menos' : `Ver todos os ${state.transactions.length}`;
  }
  const visibleTransactions = state.showAllTransactions ? state.transactions : state.transactions.slice(0, 12);
  $('#transactionList').innerHTML = visibleTransactions.length ? visibleTransactions.map((item) => {
    const receiptItems = item.receipt?.items || [];
    const details = `${escapeHtml(item.category || 'Geral')} · ${escapeHtml(item.method)} · ${formatDate(item.date)}${item.hasReceipt || item.receipt ? ` · ${receiptItems.length} ${receiptItems.length === 1 ? 'item' : 'itens'}` : ''}`;
    const receiptLink = item.hasReceipt || item.receipt
      ? `<a class="small-btn" data-receipt-link href="/api/transactions/${item.id}/receipt" target="_blank" rel="noreferrer">ver recibo</a>`
      : '';
    return `
    <div class="tx-item" ${item.pendencyId ? `data-open="${item.pendencyId}"` : ''}>
      <div class="pendency-main"><div><strong>${escapeHtml(item.title)}</strong><div class="muted">${details}</div>${receiptLink ? `<div style="margin-top:8px">${receiptLink}</div>` : ''}</div><span class="amount">${item.kind === 'recebimento' ? '+' : '−'} ${formatMoney(item.amountCents)}</span></div>
    </div>`;
  }).join('') : '<div class="empty-state">Registre um pagamento ou recebimento a partir de uma pendência.</div>';
  void today;
}

function renderDocuments() {
  $('#missingDocs').innerHTML = state.missingDocuments.length ? state.missingDocuments.map((item) => `
    <div class="mini-item" data-open="${item.pendencyId}">
      <div><strong>${escapeHtml(item.item.text)}</strong><div class="muted">${escapeHtml(item.pendencyTitle)} · ${formatDate(item.dueAt)}${item.waitingFor ? ` · aguardando ${escapeHtml(item.waitingFor)}` : ''}</div></div>
      <span class="badge amber">Faltando</span>
    </div>`).join('') : '<div class="empty-state">Nenhum documento faltando.</div>';
  $('#documentList').innerHTML = state.documents.length ? state.documents.map((item) => {
    const href = item.href || `/api/pendencies/${item.pendencyId}/attachments/${item.attachment?.id || ''}`;
    const name = item.attachment?.name || item.pendencyTitle || 'Documento';
    const uploadedBy = item.attachment?.uploadedBy || '';
    return `
    <div class="doc-item">
      <div class="pendency-main"><div><strong>${escapeHtml(name)}</strong><div class="muted">${escapeHtml(item.pendencyTitle)} · ${formatDate(item.dueAt)}${uploadedBy ? ` · ${escapeHtml(uploadedBy)}` : ''}</div></div>
      <a class="secondary-btn" href="${escapeHtml(href)}" target="_blank" rel="noreferrer">Abrir</a></div>
    </div>`;
  }).join('') : '<div class="empty-state">Anexe fotos, PDFs e comprovantes nas pendências.</div>';
}

function renderWorkspaces() {
  const options = state.workspaces.map((item) => `<option value="${item.id}" ${item.id === state.workspaceId ? 'selected' : ''}>${escapeHtml(item.name)}</option>`).join('');
  $('#workspaceSelect').innerHTML = options;
  $('#workspaceSelectMobile').innerHTML = options;
  $('#capWorkspace').innerHTML = options;
  $('#workspaceCards').innerHTML = state.workspaces.length ? state.workspaces.map((item) => `
    <article class="workspace-card ${item.id === state.workspaceId ? 'coding' : ''}">
      <div class="pendency-main"><div><h4>${escapeHtml(item.name)}</h4><div class="muted">${escapeHtml(TYPE_LABELS[item.type] || item.type)}</div></div><span class="badge ${item.id === state.workspaceId ? 'blue' : 'gray'}">${item.id === state.workspaceId ? 'Atual' : 'Espaço'}</span></div>
      <p class="muted">Código: <strong>${escapeHtml(item.inviteCode)}</strong></p>
      <div class="member-list">${(item.members || []).map((member) => `<div class="member-row"><span>${escapeHtml(member.name)}${member.userId ? '' : ' · convite pendente'}</span><span class="muted">${escapeHtml(member.role)}</span></div>`).join('')}</div>
      <div class="button-row" style="margin-top:14px">
        <button class="secondary-btn" data-select-workspace="${item.id}" type="button">Abrir</button>
        <button class="ghost-btn" data-copy="${escapeHtml(item.inviteCode)}" type="button">Copiar código</button>
      </div>
    </article>`).join('') : '<div class="empty-state">Crie seu primeiro espaço para começar.</div>';
  renderResponsibleOptions();
  const settings = currentWorkspace()?.settings || {};
  if ($('#workspaceBudgetRule')) $('#workspaceBudgetRule').value = settings.budgetRule || '50-30-20';
  if ($('#workspaceReviewDay')) $('#workspaceReviewDay').value = settings.reviewDay || 'domingo';
  if ($('#workspaceDigestTime')) $('#workspaceDigestTime').value = settings.digestTime || '08:00';
}

function renderResponsibleOptions(selected = '') {
  const workspace = currentWorkspace();
  const members = (workspace?.members || []).filter((member) => member.userId);
  const options = [`<option value="">Definir depois</option>`, ...members.map((member) => `<option value="${member.userId}" ${member.userId === selected ? 'selected' : ''}>${escapeHtml(member.name)}</option>`)].join('');
  const cap = $('#capResponsible');
  if (cap) cap.innerHTML = options;
}

let moduleShellsBuilt = false;

function formatFieldValue(field, value) {
  if (value === undefined || value === null || value === '') return '';
  if (field.type === 'money') return formatMoney(value);
  if (field.type === 'checkbox') return value ? 'Sim' : 'Não';
  if (field.type === 'date' || field.type === 'month') return formatDate(value);
  if (field.type === 'file') return value ? 'Arquivo anexado' : '';
  return String(value);
}

function recordBadge(record, module) {
  const key = ['status', 'stage', 'rsvp', 'type', 'targetType'].find((candidate) => record.data?.[candidate]);
  if (key) return `<span class="badge ${record.data[key] === 'pendente' || record.data[key] === 'vencida' ? 'amber' : 'gray'}">${escapeHtml(record.data[key])}</span>`;
  if (record.kind === 'quote') return `<span class="badge blue">${formatMoney(quoteTotalCentsClient(record.data))}</span>`;
  if (record.kind === 'product') return `<span class="badge ${Number(record.data.stockQty) <= Number(record.data.minQty || 0) ? 'amber' : 'gray'}">Estoque ${escapeHtml(record.data.stockQty ?? 0)}</span>`;
  void module;
  return '';
}

function recordActions(record) {
  const buttons = [];
  const add = (action, label, primary = false) => buttons.push(`<button class="small-btn ${primary ? 'primary' : ''}" data-record-action="${action}" data-record-id="${record.id}" type="button">${label}</button>`);
  if (record.kind === 'goal' && record.data.status !== 'concluida') add('goal-contribute', 'Aportar', true);
  if (record.kind === 'debt' && record.data.status !== 'paga') add('debt-pay', 'Pagar agora', true);
  if (record.kind === 'product') { add('stock-in', '+ Entrada'); add('stock-out', '− Saída'); }
  if (record.kind === 'quote' && record.data.status !== 'aprovada') add('quote-convert', 'Converter em recebível', true);
  if (record.kind === 'opportunity' && !['aceito', 'perdido'].includes(record.data.stage)) add('opportunity-next', 'Avançar etapa', true);
  if (record.kind === 'guest' && record.data.rsvp === 'pendente') { add('guest-confirm', 'Confirmou', true); add('guest-decline', 'Recusou'); }
  if (record.kind === 'study_session' && record.data.status !== 'feito') { add('study-done', 'Concluí', true); add('study-miss', 'Não consegui hoje'); }
  if (record.kind === 'habit') add('habit-check', 'Check-in hoje', true);
  if (record.kind === 'pet_care' && record.data.status !== 'concluido') add('petcare-done', 'Concluir cuidado', true);
  if (record.kind === 'shopping_item') add('shopping-toggle', record.data.status === 'comprado' ? 'Voltar p/ lista' : 'Já comprei', true);
  if (record.kind === 'maintenance' && record.data.status !== 'concluida') add('maintenance-next', 'Avançar status');
  if (record.kind === 'order' && !['entregue', 'cancelado'].includes(record.data.status)) add('order-done', 'Marcar entregue', true);
  return buttons.join('');
}

function storedOpenModules() {
  try { return new Set(JSON.parse(localStorage.getItem('hoje_open_modules') || '[]')); }
  catch { return new Set(); }
}

function buildModuleShells() {
  if (moduleShellsBuilt) return;
  moduleShellsBuilt = true;
  const bySection = {};
  for (const section of [...new Set(MODULES.map((item) => item.section))]) {
    const container = document.getElementById(`modules-${section}`);
    if (!container) continue;
    bySection[section] = container;
    container.innerHTML = '';
  }
  const openModules = storedOpenModules();
  for (const module of MODULES) {
    const container = bySection[module.section];
    if (!container) continue;
    const panel = document.createElement('details');
    panel.className = 'panel module-panel collapsible';
    panel.dataset.moduleKind = module.kind;
    panel.open = openModules.has(module.kind);
    panel.innerHTML = `
      <summary class="collapsible-summary">
        <span class="collapsible-text"><span class="collapsible-title">${escapeHtml(module.title)}</span><span class="muted">${escapeHtml(module.desc)}</span></span>
        <span class="module-count" id="module-count-${module.kind}"></span>
        <button class="secondary-btn" data-add-record="${module.kind}" type="button">+ Novo</button>
        <svg class="collapsible-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
      </summary>
      <div class="collapsible-body">
        <div id="module-list-${module.kind}" class="record-list"></div>
      </div>`;
    panel.addEventListener('click', (event) => {
      const button = event.target.closest('[data-add-record]');
      if (button) {
        event.preventDefault();
        event.stopPropagation();
        openRecordModal(button.dataset.addRecord);
      }
    });
    panel.addEventListener('toggle', () => {
      const current = storedOpenModules();
      if (panel.open) current.add(module.kind); else current.delete(module.kind);
      localStorage.setItem('hoje_open_modules', JSON.stringify([...current]));
    });
    container.append(panel);
  }
  const importSelect = $('#importKind');
  if (importSelect) {
    importSelect.innerHTML = MODULES.map((item) => `<option value="${item.kind}">${escapeHtml(item.title)}</option>`).join('');
  }
}

function renderModules() {
  buildModuleShells();
  for (const module of MODULES) {
    const list = document.getElementById(`module-list-${module.kind}`);
    const count = document.getElementById(`module-count-${module.kind}`);
    if (!list) continue;
    const records = recordsOf(module.kind);
    if (count) count.textContent = records.length ? String(records.length) : '';
    if (!records.length) {
      list.innerHTML = '<div class="empty-state">Nenhum registro ainda.</div>';
      continue;
    }
    const decisionWinners = new Set();
    if (module.kind === 'decision_option') {
      const groups = {};
      for (const record of records) {
        const key = record.data.decisionId || 'geral';
        if (!groups[key] || Number(record.data.score || 0) > Number(groups[key].data.score || 0)) groups[key] = record;
      }
      Object.values(groups).forEach((record) => decisionWinners.add(record.id));
    }
    list.innerHTML = records.map((record) => {
      const summary = module.fields
        .filter((field) => field.type !== 'file' && ['title', 'name'].indexOf(field.key) === -1)
        .map((field) => ({ field, value: record.data?.[field.key] }))
        .filter((item) => item.value !== '' && item.value !== undefined && item.value !== null && item.value !== false)
        .slice(0, 6)
        .map((item) => `<span class="badge gray">${escapeHtml(item.field.label)}: ${escapeHtml(formatFieldValue(item.field, item.value))}</span>`)
        .join('');
      let extra = '';
      if (record.kind === 'goal' && Number(record.data.targetCents) > 0) {
        const pct = Math.min(100, Math.round((Number(record.data.currentCents) || 0) * 100 / Number(record.data.targetCents)));
        extra = `<div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div><p class="muted">${pct}% de ${formatMoney(record.data.targetCents)}${record.data.deadline ? ` · até ${formatDate(record.data.deadline)}` : ''}</p>`;
      }
      if (record.kind === 'quote') extra = `<p class="muted">Total calculado: <strong>${formatMoney(quoteTotalCentsClient(record.data))}</strong>${record.data.validUntil ? ` · válido até ${formatDate(record.data.validUntil)}` : ''}</p>`;
      if (record.kind === 'wishlist' && record.data.status === 'esperando_48h') {
        const leftHours = Math.max(0, Math.round((new Date(record.createdAt).getTime() + 48 * 3600 * 1000 - Date.now()) / 3600000));
        extra = `<p class="muted">Quarentena: faltam cerca de ${leftHours}h para liberar a compra.</p>`;
      }
      if (decisionWinners.has(record.id)) extra = `<p class="muted"><strong>Melhor nota</strong> entre as opções desta decisão.</p>`;
      if (record.data.fileDataUrl) extra += `<p class="muted">Arquivo: ${escapeHtml(record.data.fileName || 'anexo')}</p>`;
      return `
        <article class="record-card">
          <div class="pendency-main">
            <div><h4>${escapeHtml(record.title)}</h4>${extra}<div class="record-meta">${recordBadge(record, module)}${summary}</div></div>
            <div class="button-row">
              <button class="small-btn" data-edit-record="${record.id}" data-record-kind="${record.kind}" type="button">Editar</button>
              <button class="small-btn" data-delete-record="${record.id}" type="button">Excluir</button>
            </div>
          </div>
          <div class="record-actions">${recordActions(record)}</div>
        </article>`;
    }).join('');
  }
}

function insightCard(label, value, sub = '', tone = '') {
  return `<div class="insight-card ${tone}"><span class="metric-label">${escapeHtml(label)}</span><strong>${value}</strong><span class="muted">${sub}</span></div>`;
}

function renderInsights() {
  const finance = state.financeDash;
  const financeEl = $('#financeInsights');
  if (financeEl) {
    if (!finance) {
      financeEl.innerHTML = '<h3>Visão geral</h3><p class="muted">Carregando...</p>';
    } else {
      const essentialMonthly = (finance.budgets || []).filter((item) => item.record.data.group === 'Essencial').reduce((sum, item) => sum + (Number(item.record.data.limitCents) || 0), 0);
      const emergency = essentialMonthly ? `${formatMoney(essentialMonthly * 3)} a ${formatMoney(essentialMonthly * 6)}` : 'Cadastre orçamentos “Essencial”';
      const budgetRows = (finance.budgets || []).slice(0, 5).map((item) => {
        const limit = Number(item.record.data.limitCents) || 0;
        const pct = limit ? Math.min(100, Math.round(item.spentCents * 100 / limit)) : 0;
        return `<div class="activity-row"><span>${escapeHtml(item.record.data.category || item.record.title)} · ${formatMoney(item.spentCents)} / ${formatMoney(limit)}</span><span class="badge ${pct >= 90 ? 'red' : pct >= 70 ? 'amber' : 'gray'}">${pct}%</span></div>`;
      }).join('');
      const anomalyRows = (finance.utilityAnomalies || []).slice(0, 4).map((item) => `<div class="activity-row"><span>Conta de ${escapeHtml(item.utility)} fora do padrão</span><span class="badge red">+${escapeHtml(item.changePercent)}%</span></div>`).join('');
      const cashRows = (finance.cashflow || []).map((item) => `<div class="activity-row"><span>${escapeHtml(item.month)}</span><span>${formatMoney(item.incomeCents)} · −${formatMoney(item.expenseCents)} · <strong>${formatMoney(item.netCents)}</strong></span></div>`).join('');
      financeEl.innerHTML = `
        <div class="panel-head"><div><h3>Visão geral</h3><p class="muted">Reserva de emergência ideal (3–6× essenciais): <strong>${emergency}</strong></p></div></div>
        <div class="insight-grid">
          ${insightCard('Saldo nas contas', formatMoney(finance.accountsTotalCents), `${(finance.accounts || []).length} conta(s) cadastrada(s)`)}
          ${insightCard('Livre estimado', formatMoney(finance.safeToSpendCents), `${formatMoney(finance.payableNext30Cents)} comprometido nos próximos 30 dias`, 'warning')}
          ${insightCard('Assinaturas', `${formatMoney(finance.subscriptions.monthlyCents)}/mês`, `${formatMoney(finance.subscriptions.annualCents)} por ano em ${finance.subscriptions.records.length} assinatura(s)`)}
          ${insightCard('Apostas/bets (30d)', formatMoney(finance.bets.last30Cents), `${finance.bets.pendencies.length} pendência(s) com esse padrão`, finance.bets.last30Cents ? 'danger' : '')}
          ${insightCard('Dívidas ativas', formatMoney(finance.debts.totalBalanceCents), `mínimo de ${formatMoney(finance.debts.totalMinimumCents)}/mês`, finance.debts.totalBalanceCents ? 'danger' : '')}
          ${insightCard('Metas', `${formatMoney(finance.goals.currentCents)} / ${formatMoney(finance.goals.targetCents)}`, `aporte sugerido de ${formatMoney(finance.goals.monthlyCents)}/mês`)}
        </div>
        ${budgetRows ? `<h4 style="margin-top:16px">Orçamentos do mês</h4>${budgetRows}` : ''}
        ${anomalyRows ? `<h4 style="margin-top:16px">Contas fora do padrão</h4>${anomalyRows}` : ''}
        ${cashRows ? `<h4 style="margin-top:16px">Fluxo recente</h4>${cashRows}` : ''}`;
    }
  }

  const homeEl = $('#homeInsights');
  if (homeEl) {
    const today = todayLocal();
    const shopping = recordsOf('shopping_item').filter((item) => item.data.status !== 'comprado');
    const pantry = recordsOf('pantry_item').filter((item) => item.data.expiryDate && item.data.expiryDate >= today && item.data.expiryDate <= addDays(today, 30));
    const maintenance = recordsOf('maintenance').filter((item) => item.data.status !== 'concluida');
    const tasks = recordsOf('household_task').filter((item) => item.data.status !== 'concluida');
    homeEl.innerHTML = `<h3>Casa hoje</h3><div class="insight-grid">
      ${insightCard('Para comprar', shopping.length, `${formatMoney(shopping.reduce((s, i) => s + (Number(i.data.unitPriceCents) || 0) * (Number(i.data.quantity) || 1), 0))} estimado`)}
      ${insightCard('Vencendo na despensa', pantry.length, 'próximos 30 dias', pantry.length ? 'warning' : '')}
      ${insightCard('Manutenções abertas', maintenance.length, tasks.length ? `${tasks.length} tarefa(s) da casa pendente(s)` : '')}
    </div>`;
  }

  const businessEl = $('#businessInsights');
  if (businessEl) {
    const dash = state.businessDash;
    businessEl.innerHTML = dash ? `<div class="insight-grid">
      ${insightCard('Estoque a custo', formatMoney(dash.stockValueCents), `potencial de venda ${formatMoney(dash.potentialSaleValueCents)}`)}
      ${insightCard('Estoque mínimo', dash.lowStock.length, 'produto(s) pedindo reposição', dash.lowStock.length ? 'warning' : '')}
      ${insightCard('Pipeline ponderado', formatMoney(dash.opportunities.weightedCents), `${dash.opportunities.count} oportunidade(s)`)}
      ${insightCard('A receber atrasado', formatMoney(dash.receivables.overdueCents), `total ${formatMoney(dash.receivables.totalCents)}`, dash.receivables.overdueCents ? 'danger' : '')}
      ${insightCard('Orçamentos pendentes', formatMoney(dash.quotes.pendingCents), `${dash.quotes.expired.length} expirado(s)`)}
      ${insightCard('Vendas registradas', formatMoney(dash.orders.revenueCents), `${dash.orders.count} pedido(s) · ${Math.round(dash.team.workedMinutes / 60)}h trabalhadas`, '')}
    </div>` : '<p class="muted">Carregando leitura do negócio...</p>';
  }

  const lifeEl = $('#lifeInsights');
  if (lifeEl) {
    const dash = state.lifeDash;
    const nextEvent = dash?.events?.[0];
    lifeEl.innerHTML = `<h3>Vida esta semana</h3><div class="insight-grid">
      ${insightCard('Estudo', `${Math.round((dash?.studyMinutesWeek || 0) / 60 * 10) / 10}h`, 'minutos feitos nos últimos 7 dias')}
      ${insightCard('Treinos', dash?.workoutCountWeek || 0, 'sessões nos últimos 7 dias')}
      ${insightCard('Hábitos', dash?.habitEntriesWeek || 0, 'check-ins nos últimos 7 dias')}
      ${insightCard('Próximo evento', nextEvent ? escapeHtml(nextEvent.title) : '—', nextEvent ? formatDate(nextEvent.data.date) : 'nenhum próximo')}
      ${insightCard('RSVP pendente', dash?.pendingGuests || 0, 'convidados sem resposta', dash?.pendingGuests ? 'warning' : '')}
      ${insightCard('Pets', dash?.petCareDue?.length || 0, 'cuidado(s) nos próximos 7 dias', dash?.petCareDue?.length ? 'warning' : '')}
    </div>`;
  }
}

function renderNotifications() {
  const unread = state.notifications.filter((item) => !item.readAt).length;
  const badge = $('#notificationBadge');
  if (badge) {
    badge.hidden = !unread;
    badge.textContent = unread;
  }
  const list = $('#notificationList');
  if (!list) return;
  list.innerHTML = state.notifications.length ? state.notifications.slice(0, 80).map((item) => `
    <button class="mini-item notification-item ${item.readAt ? '' : 'unread'}" data-notification-id="${item.id}" type="button" style="text-align:left;width:100%">
      <span><strong>${escapeHtml(item.title)}</strong><br><span class="muted">${escapeHtml(item.body || '')}</span></span>
      <span class="badge ${item.readAt ? 'gray' : 'blue'}">${item.readAt ? 'Lida' : 'Nova'}</span>
    </button>`).join('') : '<div class="empty-state">Nada para avisar agora. Atrasos, espera longa, estoque mínimo e documentos vencendo aparecem aqui.</div>';
}

function recordFieldHtml(field, value) {
  const id = `rec-${field.key}`;
  let control = '';
  const common = `id="${id}" data-record-field="${field.key}"`;
  if (field.type === 'textarea') {
    control = `<textarea ${common} rows="3" placeholder="${escapeHtml(field.placeholder || '')}">${escapeHtml(value ?? '')}</textarea>`;
  } else if (field.type === 'select') {
    let options = field.options || [];
    if (field.optionsFrom) {
      options = [{ value: '', label: 'Escolher...' }, ...recordsOf(field.optionsFrom).map((record) => ({ value: record.id, label: record.title }))];
    }
    control = `<select ${common}>${options.map((option) => `<option value="${escapeHtml(option.value)}" ${String(value ?? '') === String(option.value) ? 'selected' : ''}>${escapeHtml(option.label)}</option>`).join('')}</select>`;
  } else if (field.type === 'checkbox') {
    control = `<input ${common} type="checkbox" ${value ? 'checked' : ''} />`;
  } else if (field.type === 'file') {
    control = `<input ${common} type="file" accept="image/*,.pdf" />${value ? `<span class="muted">Atual: ${escapeHtml((value && 'anexo') || '')}</span>` : ''}`;
  } else if (field.type === 'money') {
    const moneyValue = value === undefined || value === null || value === '' ? '' : (Number(value) / 100).toFixed(2).replace('.', ',');
    control = `<input ${common} inputmode="decimal" value="${escapeHtml(moneyValue)}" placeholder="0,00" />`;
  } else {
    control = `<input ${common} type="${field.type}" value="${escapeHtml(value ?? '')}" placeholder="${escapeHtml(field.placeholder || '')}" />`;
  }
  return `<label ${field.wide ? 'style="grid-column:1/-1"' : ''}>${escapeHtml(field.label)}${control}</label>`;
}

function openRecordModal(kind, recordId = '') {
  const module = moduleByKind(kind);
  if (!module) return;
  const record = recordId ? recordById(recordId) : null;
  state.recordEditing = { kind, id: record?.id || null };
  $('#recordModalKind').textContent = module.title;
  $('#recordModalTitle').textContent = record ? `Editar — ${record.title}` : `Novo — ${module.title}`;
  $('#recordError').textContent = '';
  const today = todayLocal();
  $('#recordFields').innerHTML = module.fields.map((field) => {
    let value = record?.data?.[field.key];
    if (value === undefined && field.type === 'date' && /date|due|valid|deadline|next|expiry|planned|follow/i.test(field.key)) value = today;
    if (value === undefined && field.type === 'month') value = today.slice(0, 7);
    if (value === undefined && field.type === 'select' && field.options?.length && record) value = field.options[0].value;
    return recordFieldHtml(field, value);
  }).join('');
  openDialog('recordModal');
}

async function patchRecordData(record, patch) {
  const data = await api(`/api/records/${record.id}`, { method: 'PATCH', body: JSON.stringify({ data: { ...record.data, ...patch } }) });
  await loadAll();
  return data.record;
}

async function handleRecordAction(action, record) {
  const promptMoney = (label) => {
    const answer = prompt(label);
    if (answer === null) return null;
    return parseMoney(answer);
  };
  try {
    if (action === 'goal-contribute') {
      const amountCents = promptMoney('Quanto quer aportar (R$)?');
      if (!amountCents) return;
      await api(`/api/finance/goals/${record.id}/contribute`, { method: 'POST', body: JSON.stringify({ amountCents, direction: 'contribuicao' }) });
      toast('Aporte registrado na meta.');
    } else if (action === 'debt-pay') {
      const amountCents = promptMoney(`Quanto pagar em ${record.title} (R$)?`);
      if (!amountCents) return;
      await api(`/api/finance/debts/${record.id}/pay`, { method: 'POST', body: JSON.stringify({ amountCents }) });
      toast('Pagamento de dívida registrado.');
    } else if (action === 'stock-in' || action === 'stock-out') {
      const answer = prompt(action === 'stock-in' ? 'Quantidade que entrou:' : 'Quantidade que saiu:');
      if (answer === null) return;
      const qty = Math.trunc(Number(String(answer).replace(',', '.')) || 0);
      if (!qty) return toast('Informe uma quantidade válida.');
      await api('/api/business/stock-move', { method: 'POST', body: JSON.stringify({ workspaceId: state.workspaceId, productId: record.id, delta: action === 'stock-in' ? qty : -qty, reason: 'Ajuste pelo módulo de produtos' }) });
      toast('Estoque atualizado.');
    } else if (action === 'quote-convert') {
      if (!confirm('Converter este orçamento aprovado em conta a receber?')) return;
      await api(`/api/business/quotes/${record.id}/convert`, { method: 'POST', body: '{}' });
      toast('Recebível criado a partir do orçamento.');
      showView('hoje');
    } else if (action === 'opportunity-next') {
      const stages = ['novo', 'qualificado', 'orcamento_enviado', 'follow_up', 'aceito'];
      const next = stages[Math.min(stages.length - 1, stages.indexOf(record.data.stage) + 1)];
      await patchRecordData(record, { stage: next });
      toast(`Etapa: ${next.replaceAll('_', ' ')}`);
      return;
    } else if (action === 'guest-confirm') {
      await patchRecordData(record, { rsvp: 'confirmado' });
      return;
    } else if (action === 'guest-decline') {
      await patchRecordData(record, { rsvp: 'recusou' });
      return;
    } else if (action === 'study-done') {
      const answer = prompt('Minutos feitos hoje:', String(record.data.minutesPlanned || 25));
      if (answer === null) return;
      await patchRecordData(record, { status: 'feito', minutesDone: Math.trunc(Number(answer) || 0) });
      return;
    } else if (action === 'study-miss') {
      const base = record.data.plannedDate || todayLocal();
      await patchRecordData(record, { status: 'reagendado', plannedDate: addDays(base, 1) });
      toast('Reagendado para amanhã, sem perder o fio.');
      return;
    } else if (action === 'habit-check') {
      await api('/api/records', { method: 'POST', body: JSON.stringify({ workspaceId: state.workspaceId, kind: 'habit_entry', data: { habitId: record.id, habitName: record.title, date: todayLocal(), done: true, value: 1 } }) });
      await loadAll();
      toast('Check-in registrado.');
      return;
    } else if (action === 'petcare-done') {
      await patchRecordData(record, { status: 'concluido', done: true });
      return;
    } else if (action === 'shopping-toggle') {
      await patchRecordData(record, { status: record.data.status === 'comprado' ? 'pendente' : 'comprado' });
      return;
    } else if (action === 'maintenance-next') {
      const stages = ['solicitada', 'orcamento', 'aprovada', 'em_execucao', 'concluida'];
      const next = stages[Math.min(stages.length - 1, stages.indexOf(record.data.status) + 1)];
      await patchRecordData(record, { status: next });
      return;
    } else if (action === 'order-done') {
      await patchRecordData(record, { status: 'entregue' });
      return;
    }
    await loadAll();
  } catch (error) {
    toast(error.message);
  }
}

async function seedCompleteExamples() {
  const ws = state.workspaceId;
  const today = todayLocal();
  const create = async (kind, data) => {
    const result = await api('/api/records', { method: 'POST', body: JSON.stringify({ workspaceId: ws, kind, data }) });
    return result.record;
  };

  await create('account', { name: 'Conta principal', institution: 'Banco exemplo', type: 'Corrente', balanceCents: 500000 });
  await create('budget', { month: today.slice(0, 7), category: 'Mercado', group: 'Essencial', limitCents: 120000 });
  await create('budget', { month: today.slice(0, 7), category: 'Lazer', group: 'Estilo de vida', limitCents: 30000 });
  await create('goal', { title: 'Reserva de emergência', targetType: 'Reserva de emergência', targetCents: 1000000, currentCents: 250000, monthlyCents: 50000, deadline: addDays(today, 180), status: 'em andamento' });
  await create('debt', { name: 'Cartão de crédito', type: 'Cartão rotativo', balanceCents: 80000, aprPercent: 8, minPaymentCents: 20000, dueDate: addDays(today, 10), installmentsLeft: 4, status: 'ativa' });
  await create('card', { name: 'Cartão principal', issuer: 'Banco exemplo', limitCents: 300000, closingDay: 5, dueDay: 12 });
  await create('subscription', { name: 'Streaming de filmes', amountCents: 3990, billingDay: 10, category: 'Assinaturas', status: 'ativa' });
  await create('wishlist', { title: 'Fone de ouvido novo', priceCents: 30000, reason: 'O atual está falhando.', status: 'esperando_48h' });
  await create('utility_bill', { utility: 'Energia', amountCents: 16000, billDate: addDays(today, -60), dueDate: addDays(today, -50), status: 'paga' });
  await create('utility_bill', { utility: 'Energia', amountCents: 17500, billDate: addDays(today, -30), dueDate: addDays(today, -20), status: 'paga' });
  await create('utility_bill', { utility: 'Energia', amountCents: 26000, billDate: today, dueDate: addDays(today, 7), status: 'pendente' });

  await create('shopping_item', { name: 'Arroz 5 kg', quantity: 1, unitPriceCents: 2490, category: 'Mercado', status: 'pendente' });
  await create('shopping_item', { name: 'Frutas da semana', quantity: 2, unitPriceCents: 1290, category: 'Mercado', status: 'comprado' });
  await create('pantry_item', { name: 'Feijão', quantity: 2, unit: 'kg', minQty: 1, expiryDate: addDays(today, 90), location: 'Despensa' });
  await create('household_task', { title: 'Limpar banheiro', area: 'Banheiro', responsibleName: 'Família', recurrence: 'semanal', nextDate: today, status: 'pendente' });
  await create('maintenance', { title: 'Trocar resistência do chuveiro', property: 'Casa', status: 'solicitada', estimatedCents: 15000, responsibleName: 'Família', nextDate: addDays(today, 3) });
  const pet = await create('pet', { name: 'Nina', species: 'Cachorro', breed: 'SRD', weightKg: 12.5, vetName: 'Clínica exemplo' });
  await create('pet_care', { title: 'Vacina anual', petId: pet.id, type: 'Vacina', dueDate: addDays(today, 5), status: 'pendente' });

  const client = await create('client', { name: 'Maria exemplo', type: 'Pessoa', phone: '11999999999', source: 'Indicação' });
  await create('supplier', { name: 'Fornecedor exemplo', category: 'Insumos', phone: '1133333333', paymentTerms: '30 dias' });
  await create('opportunity', { title: 'Reforma de cozinha', clientId: client.id, stage: 'orcamento_enviado', valueCents: 850000, probability: 60, nextFollowUp: addDays(today, -1), ownerName: state.user?.name || '' });
  await create('quote', { title: 'Reforma de cozinha — orçamento', clientId: client.id, validUntil: addDays(today, 14), status: 'enviada', taxPercent: 6, discountCents: 0, itemsText: 'Mão de obra | 1 | 5000,00\nMateriais | 1 | 3500,00' });
  const product = await create('product', { name: 'Camiseta básica', sku: 'CAM-001', category: 'Vestuário', costCents: 3500, priceCents: 7990, stockQty: 12, minQty: 3, unit: 'un', location: 'Prateleira 1' });
  await create('order', { title: 'Pedido #1', clientId: client.id, productId: product.id, quantity: 2, channel: 'WhatsApp', status: 'novo', totalCents: 15980, paymentMethod: 'Pix', dueDate: today });
  const employee = await create('employee', { name: 'Ana ajudante', role: 'Produção', phone: '11988888888', hourlyCents: 2500, startDate: today, status: 'ativo' });
  await create('shift', { employeeId: employee.id, date: today, startTime: '09:00', endTime: '17:00', area: 'Produção' });
  await create('time_entry', { employeeId: employee.id, date: addDays(today, -1), workedMinutes: 480, extraMinutes: 30 });
  await create('epi_item', { employeeName: 'Ana ajudante', item: 'Uniforme', deliveredDate: today, status: 'entregue' });

  const event = await create('event', { title: 'Festa em família', type: 'Festa', date: addDays(today, 30), location: 'Casa', expectedGuests: 20, budgetCents: 300000 });
  await create('guest', { name: 'Ana convidada', eventId: event.id, companions: 1, rsvp: 'pendente' });
  await create('itinerary_item', { title: 'Receber convidados', eventId: event.id, date: addDays(today, 30), startTime: '18:00', location: 'Casa' });
  const subject = await create('study_subject', { name: 'Matemática', examTarget: 'Concurso exemplo', priority: 'alta', hoursGoalWeek: 6 });
  await create('study_session', { subjectId: subject.id, plannedDate: today, minutesPlanned: 60, minutesDone: 0, topics: 'Equações', questionsDone: 0, correctAnswers: 0, status: 'planejado' });
  await create('book', { title: 'Livro de hábitos', author: 'Autor exemplo', pagesTotal: 320, pagesRead: 40, status: 'lendo', rating: 4 });
  await create('workout_session', { title: 'Treino de força', date: today, type: 'Musculação', durationMinutes: 60, calories: 350, exercises: 'Agachamento 3×10 · Supino 3×8' });
  await create('body_measure', { label: today, date: today, weightKg: 72, waistCm: 84, chestCm: 102, armCm: 34 });
  const habit = await create('habit', { name: 'Beber água', targetWeekly: 7, active: true });
  await create('habit_entry', { habitId: habit.id, habitName: 'Beber água', date: today, done: true, value: 2 });
  const decision = await create('decision', { title: 'Trocar de celular', question: 'Qual opção entrega melhor custo-benefício?', deadline: addDays(today, 14), status: 'comparando' });
  await create('decision_option', { name: 'Celular A', decisionId: decision.id, priceCents: 180000, score: 8, pros: 'Bateria melhor', cons: 'Câmera inferior', specs: '128 GB' });
  await create('decision_option', { name: 'Celular B', decisionId: decision.id, priceCents: 220000, score: 9, pros: 'Câmera melhor', cons: 'Mais caro', specs: '256 GB' });
  await create('document', { title: 'Passaporte', category: 'Documentos pessoais', holder: 'Família', expiresAt: addDays(today, 365), location: 'Casa', fileName: 'passaporte.pdf' });
}

function renderAll() {
  renderWorkspaces();
  renderMetrics();
  renderWaitingAndActivity();
  renderPendencies();
  renderMoney();
  renderDocuments();
  renderModules();
  renderInsights();
  renderNotifications();
}

async function loadAll() {
  if (!state.workspaceId) {
    state.pendencies = [];
    state.transactions = [];
    state.activities = [];
    state.documents = [];
    state.missingDocuments = [];
    state.records = [];
    state.notifications = [];
    state.financeDash = null;
    state.businessDash = null;
    state.lifeDash = null;
    state.summary = null;
    renderAll();
    return;
  }
  const ws = encodeURIComponent(state.workspaceId);
  const today = todayLocal();
  const [pendenciesRes, transactionsRes, activitiesRes, summaryRes, documentsRes, recordsRes, notificationsRes, financeRes, businessRes, lifeRes] = await Promise.all([
    api(`/api/pendencies?workspaceId=${ws}`),
    api(`/api/transactions?workspaceId=${ws}`),
    api(`/api/activities?workspaceId=${ws}`),
    api(`/api/summary?workspaceId=${ws}&today=${today}`),
    api(`/api/documents?workspaceId=${ws}`),
    api(`/api/records?workspaceId=${ws}`),
    api(`/api/notifications?workspaceId=${ws}&today=${today}`),
    api(`/api/finance/dashboard?workspaceId=${ws}&today=${today}`),
    api(`/api/business/dashboard?workspaceId=${ws}&today=${today}`),
    api(`/api/life/dashboard?workspaceId=${ws}&today=${today}`),
  ]);
  state.pendencies = pendenciesRes.pendencies || [];
  state.transactions = transactionsRes.transactions || [];
  state.activities = activitiesRes.activities || [];
  state.summary = summaryRes.summary || null;
  state.documents = documentsRes.documents || [];
  state.missingDocuments = documentsRes.missing || [];
  state.records = recordsRes.records || [];
  state.notifications = notificationsRes.notifications || [];
  state.financeDash = financeRes.dashboard || null;
  state.businessDash = businessRes.dashboard || null;
  state.lifeDash = lifeRes.dashboard || null;
  renderAll();
}

async function loadWorkspaces() {
  const data = await api('/api/workspaces');
  state.workspaces = data.workspaces || [];
  if (!state.workspaces.some((item) => item.id === state.workspaceId)) {
    state.workspaceId = state.workspaces[0]?.id || '';
  }
  if (!state.workspaceId) {
    const created = await api('/api/workspaces', { method: 'POST', body: JSON.stringify({ name: 'Casa & família', type: 'casa' }) });
    state.workspaces = [created.workspace];
    state.workspaceId = created.workspace.id;
  }
  localStorage.setItem('hoje_workspace', state.workspaceId);
  renderWorkspaces();
}

async function switchWorkspace(id) {
  if (!id || id === state.workspaceId) return;
  state.workspaceId = id;
  localStorage.setItem('hoje_workspace', id);
  state.selectedId = '';
  state.showAllTransactions = false;
  closeDialog('detailModal');
  await loadAll();
}

function fileToData(file) {
  return new Promise((resolve, reject) => {
    if (!file) return resolve(null);
    if (file.size > 4 * 1024 * 1024) return reject(new Error('Arquivo maior que 4 MB.'));
    const reader = new FileReader();
    reader.onload = () => resolve({ name: file.name, type: file.type || 'application/octet-stream', size: file.size, dataUrl: reader.result });
    reader.onerror = () => reject(new Error('Não consegui ler o arquivo.'));
    reader.readAsDataURL(file);
  });
}

function parseChecklistText(text) {
  if (!text?.trim()) return [];
  return text.split('\n').map((line) => line.trim()).filter(Boolean).map((line) => {
    const isDocument = /^doc:/i.test(line);
    return { text: line.replace(/^doc:\s*/i, ''), done: false, isDocument };
  });
}

function parseSplitText(text, payerName) {
  if (!text?.trim()) return [];
  return text.split('\n').map((line) => line.trim()).filter(Boolean).map((line) => {
    const [name, share, paid] = line.split('|').map((part) => (part || '').trim());
    return {
      name: name || 'Participante',
      shareCents: parseMoney(share),
      paidCents: paid ? parseMoney(paid) : (name === payerName ? 0 : 0),
    };
  }).filter((item) => item.name);
}

async function saveOutbox() {
  try { localStorage.setItem('hoje_outbox', JSON.stringify(state.outbox)); } catch { /* arquivo grande pode exceder */ }
}

async function flushOutbox(showToast = false) {
  if (!state.outbox.length || !navigator.onLine) return;
  let sent = 0;
  while (state.outbox.length) {
    const item = state.outbox[0];
    try {
      const created = await api('/api/pendencies?workspaceId=' + encodeURIComponent(item.body.workspaceId || state.workspaceId), {
        method: 'POST',
        body: JSON.stringify(item.body),
      });
      if (item.attachment && created.pendency?.id) {
        await api(`/api/pendencies/${created.pendency.id}/attachments`, { method: 'POST', body: JSON.stringify(item.attachment) });
      }
      state.outbox.shift();
      sent += 1;
      await saveOutbox();
    } catch {
      break;
    }
  }
  if (sent) {
    toast(`${sent} captura(s) sincronizada(s).`);
    await loadAll();
  } else if (showToast) {
    toast('A fila continua aguardando conexão.');
  }
}

function fillCaptureForm(templateKey = '') {
  const form = $('#captureForm');
  form.reset();
  $('#captureError').textContent = '';
  $('#workspaceSelect') && ($('#capWorkspace').value = state.workspaceId);
  renderResponsibleOptions(state.user?.id || '');
  $('#capResponsible').value = state.user?.id || '';
  $('#capCategory').value = 'Geral';
  $('#capDirection').value = 'nenhum';
  $('#capDue').value = todayLocal();
  $('#capPayer').value = state.user?.name || '';
  toggleSplitFields();
  if (!templateKey || !TEMPLATES[templateKey]) return;
  const template = TEMPLATES[templateKey];
  $('#capTitle').placeholder = template.title;
  $('#capCategory').value = template.category || 'Geral';
  $('#capDirection').value = template.direction || 'nenhum';
  if (template.waitingFor) $('#capWaitingFor').value = template.waitingFor;
  if (template.recurrence) $('#capRecurrence').value = template.recurrence;
  if (typeof template.dueOffset === 'number') $('#capDue').value = addDays(todayLocal(), template.dueOffset);
  if (template.checklist) {
    $('#capChecklist').value = template.checklist.map((item) => `${item.isDocument ? 'DOC: ' : ''}${item.text}`).join('\n');
  }
  toggleSplitFields();
}

function toggleSplitFields() {
  const isSplit = $('#capDirection').value === 'ratear';
  $('#capSplitWrap').hidden = !isSplit;
  $('#capPayerWrap').hidden = !isSplit;
}

function openCapture(templateKey = '') {
  fillCaptureForm(templateKey);
  openDialog('captureModal');
  setTimeout(() => $('#capTitle').focus(), 60);
}

function bindOpenCaptureButtons() {
  $$('.open-capture').forEach((button) => {
    button.onclick = () => openCapture();
  });
}

async function handleCaptureSubmit(event) {
  event.preventDefault();
  const errorEl = $('#captureError');
  errorEl.textContent = '';
  const workspaceId = $('#capWorkspace').value || state.workspaceId;
  const amountCents = parseMoney($('#capAmount').value);
  const direction = $('#capDirection').value;
  const payerName = $('#capPayer').value.trim() || state.user?.name || '';
  let splitParticipants = direction === 'ratear' ? parseSplitText($('#capSplit').value, payerName) : [];
  if (direction === 'ratear' && amountCents && !splitParticipants.length) {
    splitParticipants = [
      { name: payerName || 'Eu', shareCents: amountCents, paidCents: amountCents },
    ];
  }
  if (direction === 'ratear') {
    splitParticipants = splitParticipants.map((item) => ({
      ...item,
      paidCents: item.name === payerName && !item.paidCents && amountCents ? amountCents : item.paidCents,
    }));
  }
  let attachment = null;
  try {
    attachment = await fileToData($('#capFile').files?.[0]);
  } catch (error) {
    errorEl.textContent = error.message;
    return;
  }
  const body = {
    workspaceId,
    title: $('#capTitle').value.trim(),
    notes: $('#capNotes').value.trim(),
    category: $('#capCategory').value.trim() || 'Geral',
    responsibleUserId: $('#capResponsible').value,
    waitingFor: $('#capWaitingFor').value.trim(),
    waitingPhone: $('#capWaitingPhone').value.trim(),
    dueAt: $('#capDue').value,
    recurrence: $('#capRecurrence').value,
    direction,
    amountCents,
    payerName: direction === 'ratear' ? payerName : '',
    splitParticipants,
    checklist: parseChecklistText($('#capChecklist').value),
    status: $('#capWaitingFor').value.trim() ? 'aguardando' : 'nova',
  };
  try {
    const created = await api(`/api/pendencies?workspaceId=${encodeURIComponent(workspaceId)}`, { method: 'POST', body: JSON.stringify(body) });
    if (attachment && created.pendency?.id) {
      await api(`/api/pendencies/${created.pendency.id}/attachments`, { method: 'POST', body: JSON.stringify(attachment) });
    }
    closeDialog('captureModal');
    if (workspaceId !== state.workspaceId) state.workspaceId = workspaceId;
    await loadAll();
    toast('Pendência capturada. Ela já está no seu Hoje.');
  } catch (error) {
    if (error.offline) {
      state.outbox.push({ body, attachment, queuedAt: new Date().toISOString() });
      await saveOutbox();
      closeDialog('captureModal');
      toast('Sem conexão: captura salva neste aparelho e será sincronizada.');
      return;
    }
    errorEl.textContent = error.message;
  }
}

function messageFor(pendency) {
  const person = ballLabel(pendency);
  const value = pendency.amountCents ? ` Valor: ${formatMoney(pendency.amountCents)}.` : '';
  const due = pendency.dueAt ? ` Prazo: ${formatDate(pendency.dueAt)}.` : '';
  const missingDoc = (pendency.checklist || []).find((item) => item.isDocument && !item.done);
  if (missingDoc) return `Olá, ${person}! Pode me enviar ${missingDoc.text.toLowerCase()}?${due} Assim consigo concluir: ${pendency.title}. Obrigado(a)!`;
  if (pendency.direction === 'receber') return `Olá, ${person}! Passando para lembrar, com educação, da pendência "${pendency.title}".${value}${due} Se já pagou, me avisa. Se precisar de outro prazo, me chama. Obrigado(a)!`;
  if (pendency.direction === 'ratear') return `Olá, ${person}! Sobre "${pendency.title}":${value}${due} Confere sua parte quando puder e me avisa quando pagar. Obrigado(a)!`;
  if (pendency.status === 'aguardando') return `Olá, ${person}! Ainda estou aguardando sobre "${pendency.title}".${value}${due} Pode me atualizar quando conseguir? Obrigado(a)!`;
  return `Olá, ${person}! Sobre "${pendency.title}":${value}${due} Pode me confirmar quando conseguir? Obrigado(a)!`;
}

function whatsappUrl(pendency) {
  let phone = String(pendency.waitingPhone || '').replace(/\D/g, '');
  if (phone && !phone.startsWith('55') && phone.length <= 11) phone = `55${phone}`;
  const text = encodeURIComponent(messageFor(pendency));
  return phone ? `https://wa.me/${phone}?text=${text}` : `https://wa.me/?text=${text}`;
}

function selectedPendency() {
  return state.pendencies.find((item) => item.id === state.selectedId) || null;
}

function detailHtml(pendency) {
  const checklist = pendency.checklist || [];
  const attachments = pendency.attachments || [];
  const transactions = state.transactions.filter((item) => item.pendencyId === pendency.id);
  const settlement = pendency.settlement || [];
  const statusActions = [
    ['agendada', 'Agendar'],
    ['em_andamento', 'Fazendo'],
    ['aguardando', 'Aguardando alguém'],
    ['concluida', 'Concluir'],
  ];
  return `
    <div class="detail-grid">
      <div>
        <section class="detail-section">
          <h4>Próximo passo</h4>
          <p class="muted">${escapeHtml(pendency.status === 'aguardando' ? `A bola está com ${ballLabel(pendency)}.` : `Responsável: ${ballLabel(pendency)}.`)} Vence ${formatDate(pendency.dueAt)}.</p>
          <div class="status-row">
            ${statusActions.map(([status, label]) => `<button class="status-btn" data-status-action="${status}" type="button">${label}</button>`).join('')}
            ${isActive(pendency) ? `<button class="status-btn" data-status-action="cancelada" type="button">Cancelar</button>` : `<button class="status-btn" data-status-action="em_andamento" type="button">Reabrir</button>`}
          </div>
          <form id="detailEditForm" class="form-stack" style="margin-top:16px">
            <label>Título<input id="detailTitle" value="${escapeHtml(pendency.title)}" /></label>
            <div class="form-grid">
              <label>Vencimento<input id="detailDue" type="date" value="${escapeHtml(dateOnly(pendency.dueAt))}" /></label>
              <label>Valor em R$<input id="detailAmount" inputmode="decimal" value="${pendency.amountCents ? (pendency.amountCents / 100).toFixed(2).replace('.', ',') : ''}" placeholder="0,00" /></label>
              <label>Esperando quem?<input id="detailWaiting" value="${escapeHtml(pendency.waitingFor || '')}" placeholder="Nome ou grupo" /></label>
              <label>WhatsApp<input id="detailPhone" value="${escapeHtml(pendency.waitingPhone || '')}" placeholder="11999999999" /></label>
            </div>
            <label>Observações<textarea id="detailNotes" rows="3">${escapeHtml(pendency.notes || '')}</textarea></label>
            <button class="secondary-btn" type="submit">Salvar ajustes</button>
          </form>
        </section>

        <section class="detail-section">
          <h4>Checklist</h4>
          ${checklist.length ? checklist.map((item, index) => `
            <label class="checklist-item"><input type="checkbox" data-check-index="${index}" ${item.done ? 'checked' : ''} /><span>${escapeHtml(item.text)} ${item.isDocument ? '<span class="badge amber">Documento</span>' : ''}</span></label>`).join('') : '<p class="muted">Sem checklist.</p>'}
          <div class="inline-form">
            <input id="newCheckText" placeholder="Novo item..." />
            <label class="check-line" style="display:flex"><input id="newCheckDoc" type="checkbox" /> Documento</label>
            <button id="addCheckBtn" class="secondary-btn" type="button">Adicionar</button>
          </div>
        </section>

        ${pendency.direction === 'ratear' ? `
        <section class="detail-section">
          <h4>Rateio e acerto mínimo</h4>
          ${(pendency.splitParticipants || []).map((item, index) => `
            <div class="inline-form">
              <input value="${escapeHtml(item.name)}" data-split-name="${index}" />
              <input value="${(item.shareCents / 100).toFixed(2).replace('.', ',')}" data-split-share="${index}" inputmode="decimal" aria-label="Parte de ${escapeHtml(item.name)}" />
              <input value="${(item.paidCents / 100).toFixed(2).replace('.', ',')}" data-split-paid="${index}" inputmode="decimal" aria-label="Já pagou de ${escapeHtml(item.name)}" />
            </div>`).join('')}
          <button id="saveSplitBtn" class="secondary-btn" type="button" style="margin-top:10px">Recalcular acerto</button>
          <div style="margin-top:12px">
            ${settlement.length ? settlement.map((item) => `<div class="settlement-row"><span>${escapeHtml(item.from)} → ${escapeHtml(item.to)}</span><strong>${formatMoney(item.amountCents)}</strong></div>`).join('') : '<p class="muted">Tudo acertado por aqui.</p>'}
          </div>
        </section>` : ''}

        <section class="detail-section">
          <h4>Registrar dinheiro</h4>
          <div class="form-grid">
            <label>Tipo<select id="txDetailKind"><option value="pagamento">Pagamento</option><option value="recebimento" ${pendency.direction === 'receber' ? 'selected' : ''}>Recebimento</option></select></label>
            <label>Valor R$<input id="txDetailAmount" inputmode="decimal" placeholder="0,00" /></label>
            <label>Forma<select id="txDetailMethod"><option>Pix</option><option>Cartão</option><option>Boleto</option><option>Dinheiro</option><option>Transferência</option></select></label>
            <label>Data<input id="txDetailDate" type="date" value="${todayLocal()}" /></label>
          </div>
          <label class="check-line" style="margin-top:10px"><input id="txDetailComplete" type="checkbox" /> Concluir pendência junto</label>
          <button id="saveTxBtn" class="primary-btn" type="button" style="margin-top:12px">Registrar lançamento</button>
          ${transactions.length ? `<div style="margin-top:12px">${transactions.map((item) => `<div class="activity-row"><span>${escapeHtml(item.title)} · ${escapeHtml(item.method)}</span><strong>${formatMoney(item.amountCents)}</strong></div>`).join('')}</div>` : ''}
        </section>
      </div>

      <div>
        <section class="detail-section">
          <h4>Mensagem pronta</h4>
          <textarea id="detailMessage" rows="5">${escapeHtml(messageFor(pendency))}</textarea>
          <div class="button-row" style="margin-top:10px">
            <a class="primary-btn" href="${whatsappUrl(pendency)}" target="_blank" rel="noreferrer">Enviar no WhatsApp</a>
            <button id="copyMessageBtn" class="secondary-btn" type="button">Copiar</button>
          </div>
          <p class="muted">Sem telefone cadastrado, o WhatsApp abre para você escolher o contato.</p>
        </section>

        <section class="detail-section">
          <h4>Arquivos</h4>
          ${attachments.length ? attachments.map((item) => `
            <div class="attachment-row"><span>${escapeHtml(item.name)}<br><small class="muted">${escapeHtml(item.uploadedBy || '')}</small></span><span class="button-row"><a class="ghost-btn" href="/api/pendencies/${pendency.id}/attachments/${item.id}" target="_blank" rel="noreferrer">Abrir</a><button class="ghost-btn" data-delete-attachment="${item.id}" type="button">Excluir</button></span></div>`).join('') : '<p class="muted">Nenhum arquivo ainda.</p>'}
          <label style="margin-top:12px">Anexar foto/PDF<input id="detailFile" type="file" accept="image/*,.pdf" /></label>
          <button id="uploadAttachmentBtn" class="secondary-btn" type="button" style="margin-top:10px">Anexar arquivo</button>
        </section>

        <section class="detail-section">
          <h4>Histórico</h4>
          <div id="detailActivity" class="mini-list"><p class="muted">Carregando...</p></div>
        </section>
      </div>
    </div>`;
}

async function refreshDetailActivity() {
  const pendency = selectedPendency();
  const target = $('#detailActivity');
  if (!pendency || !target) return;
  try {
    const data = await api(`/api/activities?workspaceId=${encodeURIComponent(pendency.workspaceId)}&pendencyId=${encodeURIComponent(pendency.id)}`);
    target.innerHTML = data.activities?.length ? data.activities.map((item) => `
      <div class="activity-row"><div><strong>${escapeHtml(item.userName)}</strong><div class="muted">${escapeHtml(item.details || item.action)}</div></div><span class="muted">${formatDate(item.createdAt)} ${new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' }).format(new Date(item.createdAt))}</span></div>`).join('') : '<p class="muted">Sem movimentação registrada.</p>';
  } catch {
    target.innerHTML = '<p class="muted">Histórico indisponível offline.</p>';
  }
}

async function renderDetail() {
  const pendency = selectedPendency();
  if (!pendency) return;
  $('#detailModalTitle').textContent = pendency.title;
  $('#detailContent').innerHTML = detailHtml(pendency);
  refreshDetailActivity();

  $$('[data-status-action]').forEach((button) => {
    button.onclick = async () => {
      try {
        if (button.dataset.statusAction === 'concluida') {
          await api(`/api/pendencies/${pendency.id}/complete`, { method: 'POST', body: '{}' });
          toast('Pendência concluída.');
        } else {
          await api(`/api/pendencies/${pendency.id}`, { method: 'PATCH', body: JSON.stringify({ status: button.dataset.statusAction }) });
          toast(`Status atualizado para ${STATUS_LABELS[button.dataset.statusAction]}.`);
        }
        await loadAll();
        if (selectedPendency()) renderDetail();
      } catch (error) { toast(error.message); }
    };
  });

  $('#detailEditForm').onsubmit = async (event) => {
    event.preventDefault();
    try {
      await api(`/api/pendencies/${pendency.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          title: $('#detailTitle').value.trim(),
          dueAt: $('#detailDue').value,
          amountCents: parseMoney($('#detailAmount').value),
          waitingFor: $('#detailWaiting').value.trim(),
          waitingPhone: $('#detailPhone').value.trim(),
          notes: $('#detailNotes').value.trim(),
          status: $('#detailWaiting').value.trim() && isActive(pendency) && pendency.status !== 'aguardando' ? 'aguardando' : pendency.status,
        }),
      });
      await loadAll();
      renderDetail();
      toast('Ajustes salvos.');
    } catch (error) { toast(error.message); }
  };

  $$('[data-check-index]').forEach((checkbox) => {
    checkbox.onchange = async () => {
      const checklist = (selectedPendency().checklist || []).map((item, index) => index === Number(checkbox.dataset.checkIndex) ? { ...item, done: checkbox.checked } : item);
      try {
        await api(`/api/pendencies/${pendency.id}`, { method: 'PATCH', body: JSON.stringify({ checklist }) });
        await loadAll();
        renderDetail();
      } catch (error) { toast(error.message); await loadAll(); renderDetail(); }
    };
  });

  $('#addCheckBtn').onclick = async () => {
    const text = $('#newCheckText').value.trim();
    if (!text) return;
    const checklist = [...(selectedPendency().checklist || []), { text, done: false, isDocument: $('#newCheckDoc').checked }];
    await api(`/api/pendencies/${pendency.id}`, { method: 'PATCH', body: JSON.stringify({ checklist }) });
    await loadAll();
    renderDetail();
  };

  const saveSplit = $('#saveSplitBtn');
  if (saveSplit) {
    saveSplit.onclick = async () => {
      const participants = (selectedPendency().splitParticipants || []).map((item, index) => ({
        name: $(`[data-split-name="${index}"]`).value.trim() || item.name,
        shareCents: parseMoney($(`[data-split-share="${index}"]`).value),
        paidCents: parseMoney($(`[data-split-paid="${index}"]`).value),
      }));
      try {
        await api(`/api/pendencies/${pendency.id}/splits`, {
          method: 'POST',
          body: JSON.stringify({ amountCents: selectedPendency().amountCents, payerName: selectedPendency().payerName, participants }),
        });
        await loadAll();
        renderDetail();
        toast('Acerto recalculado.');
      } catch (error) { toast(error.message); }
    };
  }

  $('#saveTxBtn').onclick = async () => {
    const amountCents = parseMoney($('#txDetailAmount').value);
    if (!amountCents) { toast('Informe o valor do lançamento.'); return; }
    try {
      await api(`/api/pendencies/${pendency.id}/transactions`, {
        method: 'POST',
        body: JSON.stringify({
          kind: $('#txDetailKind').value,
          amountCents,
          method: $('#txDetailMethod').value,
          date: $('#txDetailDate').value,
          title: pendency.title,
          completePendency: $('#txDetailComplete').checked,
        }),
      });
      await loadAll();
      renderDetail();
      toast('Lançamento registrado.');
    } catch (error) { toast(error.message); }
  };

  $('#copyMessageBtn').onclick = async () => {
    try {
      await navigator.clipboard.writeText($('#detailMessage').value);
      toast('Mensagem copiada.');
    } catch { $('#detailMessage').select(); document.execCommand?.('copy'); toast('Mensagem selecionada para copiar.'); }
  };

  $$('[data-delete-attachment]').forEach((button) => {
    button.onclick = async () => {
      if (!confirm('Excluir este arquivo?')) return;
      await api(`/api/pendencies/${pendency.id}/attachments/${button.dataset.deleteAttachment}`, { method: 'DELETE' });
      await loadAll();
      renderDetail();
    };
  });

  $('#uploadAttachmentBtn').onclick = async () => {
    try {
      const attachment = await fileToData($('#detailFile').files?.[0]);
      if (!attachment) { toast('Escolha um arquivo primeiro.'); return; }
      await api(`/api/pendencies/${pendency.id}/attachments`, { method: 'POST', body: JSON.stringify(attachment) });
      await loadAll();
      renderDetail();
      toast('Arquivo anexado.');
    } catch (error) { toast(error.message); }
  };
}

async function openDetail(id) {
  state.selectedId = id;
  await renderDetail();
  openDialog('detailModal');
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    const next = text[i + 1];
    if (quoted) {
      if (char === '"' && next === '"') { field += '"'; i += 1; }
      else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"') quoted = true;
    else if (char === ',') { row.push(field); field = ''; }
    else if (char === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else if (char !== '\r') field += char;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows.filter((item) => item.some((cell) => String(cell).trim()));
}

function normalizeKey(value) {
  return String(value || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '_');
}

function normalizedRows(csvRows) {
  if (csvRows.length < 2) return [];
  const headers = csvRows[0].map(normalizeKey);
  return csvRows.slice(1).map((cells) => Object.fromEntries(headers.map((header, index) => [header, cells[index] || ''])));
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function finishAuth(data) {
  setToken(data.token);
  state.user = data.user;
  $('#authView').hidden = true;
  $('#appView').hidden = false;
  $('#currentUser').textContent = `${data.user.name} · ${data.user.email}`;
  return loadWorkspaces().then(loadAll).then(() => flushOutbox(false));
}

async function enterExistingSession() {
  const data = await api('/api/me');
  if (!data.user) throw new Error('Sessão inválida');
  state.user = data.user;
  $('#authView').hidden = true;
  $('#appView').hidden = false;
  $('#currentUser').textContent = `${data.user.name} · ${data.user.email}`;
  await loadWorkspaces();
  await loadAll();
  await flushOutbox(false);
}

const RECEIPT_CATEGORY_OPTIONS = ['Mercado', 'Restaurante', 'Delivery', 'Farmácia', 'Saúde', 'Transporte', 'Combustível', 'Casa', 'Manutenção', 'Contas', 'Educação', 'Lazer', 'Vestuário', 'Pet', 'Beleza', 'Eletrônicos', 'Serviços', 'Negócio', 'Impostos', 'Outros'];
const RECEIPT_DOCUMENT_LABELS = {
  cupom_fiscal: 'Cupom fiscal',
  nfce: 'NFC-e',
  nfe: 'NF-e',
  recibo: 'Recibo',
  comprovante_pagamento: 'Comprovante de pagamento',
  fatura: 'Fatura',
  outro: 'Documento',
};

function formatCnpj(value) {
  const digits = String(value || '').replace(/\D/g, '');
  if (digits.length !== 14) return digits;
  return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12)}`;
}

function setReceiptStep(step) {
  $('#receiptStepChoose').hidden = step !== 'choose';
  $('#receiptStepLoading').hidden = step !== 'loading';
  $('#receiptStepReview').hidden = step !== 'review';
}

function readDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Não consegui ler o arquivo.'));
    reader.readAsDataURL(file);
  });
}

async function compressReceiptImage(file) {
  if (typeof createImageBitmap !== 'function') {
    throw new Error('Não consegui abrir esta imagem neste navegador. Envie JPG/PNG ou PDF.');
  }
  let bitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error('Não consegui abrir esta imagem (HEIC pode não ser suportado no Chrome). Envie JPG/PNG ou PDF.');
  }
  try {
    const maxSide = 2000;
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height) || 1);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    let dataUrl = '';
    for (const quality of [0.86, 0.78, 0.7, 0.6, 0.5, 0.4]) {
      dataUrl = canvas.toDataURL('image/jpeg', quality);
      if (dataUrl.length * 0.75 <= 4.5 * 1024 * 1024) break;
    }
    if (dataUrl.length * 0.75 > 4.5 * 1024 * 1024) {
      throw new Error('A foto continua grande demais. Tire uma foto mais próxima do recibo.');
    }
    return {
      dataUrl,
      name: file.name.replace(/\.[^.]+$/, '') + '.jpg',
      type: 'image/jpeg',
      size: Math.round(dataUrl.length * 0.75),
    };
  } finally {
    bitmap.close?.();
  }
}

async function processReceiptFile(file) {
  if (!file) return;
  $('#receiptChooseError').textContent = '';
  let processed;
  try {
    const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
    if (isPdf) {
      if (file.size > 5 * 1024 * 1024) throw new Error('PDF maior que 5 MB. Envie um arquivo menor.');
      processed = { dataUrl: await readDataUrl(file), name: file.name, type: 'application/pdf', size: file.size };
    } else if (file.type.startsWith('image/')) {
      processed = await compressReceiptImage(file);
    } else {
      throw new Error('Use uma foto (JPG/PNG) ou um PDF do recibo.');
    }
  } catch (error) {
    setReceiptStep('choose');
    $('#receiptChooseError').textContent = error.message;
    return;
  }

  state.receiptFile = processed;
  state.receipt = { extraction: null, insights: [], aiConfigured: false, readByAi: false };
  setReceiptStep('loading');

  let scan = null;
  try {
    scan = await api('/api/receipts/scan', {
      method: 'POST',
      body: JSON.stringify({ workspaceId: state.workspaceId, dataUrl: processed.dataUrl, today: todayLocal() }),
    });
  } catch (error) {
    scan = {
      aiConfigured: false,
      extraction: null,
      scanError: true,
      insights: [{ tone: 'amber', title: 'Não consegui ler com IA', text: `${error.message} Você ainda pode preencher manualmente e salvar a foto.` }],
    };
  }

  if (scan.aiConfigured && scan.extraction) {
    state.receipt = {
      extraction: scan.extraction,
      insights: scan.insights || [],
      aiConfigured: true,
      readByAi: true,
    };
  } else {
    state.receipt = {
      extraction: null,
      insights: scan.insights?.length ? scan.insights : [{
        tone: 'amber',
        title: scan.scanError ? 'Leitura automática indisponível' : 'Leitura por IA não configurada',
        text: scan.scanError
          ? 'Confira os valores na foto e preencha manualmente. A foto será salva mesmo assim.'
          : 'Este servidor está sem a chave de IA. Preencha manualmente — a foto será salva como recibo.',
      }],
      aiConfigured: false,
      readByAi: false,
    };
  }
  fillReceiptReview();
  setReceiptStep('review');
}

function fillReceiptReview() {
  const file = state.receiptFile;
  const extraction = state.receipt?.extraction || null;
  const preview = $('#receiptPreview');
  if (file?.dataUrl?.startsWith('data:image/')) {
    preview.innerHTML = `<img src="${escapeHtml(file.dataUrl)}" alt="Foto do recibo" />`;
  } else if (file) {
    preview.innerHTML = `<div><strong>PDF · ${escapeHtml(file.name)}</strong><p class="muted">Prévia do PDF aparece nos Documentos.</p></div>`;
  } else {
    preview.innerHTML = '<p class="muted">Sem foto.</p>';
  }

  const accounts = recordsOf('account');
  $('#receiptAccount').innerHTML = '<option value="">Sem conta vinculada</option>' + accounts.map((item) => `<option value="${item.id}">${escapeHtml(item.title)}</option>`).join('');
  const usedCategories = new Set(RECEIPT_CATEGORY_OPTIONS);
  state.transactions.forEach((item) => { if (item.category) usedCategories.add(item.category); });
  recordsOf('budget').forEach((item) => { if (item.data.category) usedCategories.add(item.data.category); });
  $('#receiptCategoryList').innerHTML = [...usedCategories].map((category) => `<option value="${escapeHtml(category)}"></option>`).join('');

  $('#receiptMerchant').value = extraction?.merchant || '';
  $('#receiptAmount').value = extraction ? (Number(extraction.totalCents || 0) / 100).toFixed(2).replace('.', ',') : '';
  $('#receiptDate').value = extraction?.date || todayLocal();
  $('#receiptCategory').value = extraction?.category || '';
  $('#receiptMethod').value = extraction?.paymentMethod || '';
  $('#receiptPaidBy').value = '';
  const noteParts = [];
  if (extraction?.installments > 1) noteParts.push(`Parcelado em ${extraction.installments}×`);
  if (extraction?.notes) noteParts.push(extraction.notes);
  $('#receiptNotes').value = noteParts.join('\n');
  $('#receiptError').textContent = '';

  const rows = [];
  if (extraction) {
    const typeLabel = RECEIPT_DOCUMENT_LABELS[extraction.documentType] || 'Documento';
    const details = [formatCnpj(extraction.cnpj), extraction.time].filter(Boolean).join(' · ');
    rows.push({
      tone: 'green',
      title: 'Recibo lido',
      text: details ? `${typeLabel} · ${details}` : typeLabel,
    });
    if (extraction.notes) rows.push({ tone: 'gray', title: 'Observação da leitura', text: extraction.notes });
  }
  rows.push(...(state.receipt?.insights || []));
  $('#receiptInsights').innerHTML = rows.map((item) => `
    <div class="receipt-insight tone-${escapeHtml(item.tone || 'gray')}"><span class="dot"></span><div><strong>${escapeHtml(item.title)}</strong><br><span>${escapeHtml(item.text || '')}</span></div></div>`).join('');

  const items = extraction?.items || [];
  $('#receiptItemsCount').textContent = `${items.length} ${items.length === 1 ? 'item lido' : 'itens lidos'}`;
  $('#receiptItemsBody').innerHTML = items.length
    ? items.map((item) => `<tr><td>${escapeHtml(item.name)}</td><td>${escapeHtml(item.quantity)}</td><td>${formatMoney(item.totalCents)}</td></tr>`).join('')
    : '<tr><td colspan="3" class="muted">Nenhum item lido. Confira o valor total.</td></tr>';

  const candidates = state.pendencies.filter((item) => isActive(item) && ['pagar', 'reembolsar', 'ratear'].includes(item.direction));
  const matching = extraction ? candidates.find((item) => Number(item.amountCents) === Number(extraction.totalCents)) : null;
  $('#receiptPendencyOptions').innerHTML = `
    <label><input type="radio" name="receiptPendencyLink" value="" ${matching ? '' : 'checked'} /><span>Nenhuma pendência</span></label>
    ${candidates.map((item) => `
      <label><input type="radio" name="receiptPendencyLink" value="${item.id}" ${matching?.id === item.id ? 'checked' : ''} />
      <span><strong>${escapeHtml(item.title)}</strong><br><span class="muted">${formatDate(item.dueAt)} · ${formatMoney(item.amountCents)}</span></span></label>`).join('')}
    ${candidates.length ? '' : '<p class="muted">Nenhuma pendência a pagar em aberto.</p>'}`;
  $('#receiptLinkDetails').open = Boolean(matching);
  $('#receiptCompletePendency').checked = true;
}

function openReceipt() {
  state.receiptFile = null;
  state.receipt = null;
  $('#receiptCameraInput').value = '';
  $('#receiptFileInput').value = '';
  $('#receiptChooseError').textContent = '';
  $('#receiptMerchant').value = '';
  $('#receiptAmount').value = '';
  $('#receiptDate').value = todayLocal();
  $('#receiptCategory').value = '';
  $('#receiptMethod').value = '';
  $('#receiptPaidBy').value = '';
  $('#receiptNotes').value = '';
  $('#receiptError').textContent = '';
  $('#receiptPreview').innerHTML = '';
  $('#receiptInsights').innerHTML = '';
  $('#receiptItemsBody').innerHTML = '';
  $('#receiptItemsCount').textContent = '0 itens lidos';
  setReceiptStep('choose');
  openDialog('receiptModal');
}

async function saveReceipt(event) {
  event.preventDefault();
  const errorEl = $('#receiptError');
  errorEl.textContent = '';
  const merchant = $('#receiptMerchant').value.trim();
  const amountCents = parseMoney($('#receiptAmount').value);
  const date = $('#receiptDate').value;
  if (!merchant || !amountCents || !date) {
    errorEl.textContent = 'Preencha estabelecimento, valor e data.';
    return;
  }
  const extraction = state.receipt?.extraction || null;
  const selectedPendency = document.querySelector('input[name="receiptPendencyLink"]:checked')?.value || '';
  try {
    await api('/api/receipts', {
      method: 'POST',
      body: JSON.stringify({
        workspaceId: state.workspaceId,
        merchant,
        title: merchant,
        amountCents,
        date,
        category: $('#receiptCategory').value.trim(),
        method: $('#receiptMethod').value || 'Pix',
        accountId: $('#receiptAccount').value,
        paidByName: $('#receiptPaidBy').value.trim(),
        notes: $('#receiptNotes').value.trim(),
        pendencyId: selectedPendency || '',
        completePendency: Boolean(selectedPendency && $('#receiptCompletePendency').checked),
        cnpj: extraction?.cnpj || '',
        accessKey: extraction?.accessKey || '',
        documentType: extraction?.documentType || 'outro',
        installments: extraction?.installments || 1,
        items: extraction?.items || [],
        readByAi: Boolean(state.receipt?.readByAi),
        fileName: state.receiptFile?.name || 'Recibo',
        fileType: state.receiptFile?.type || '',
        dataUrl: state.receiptFile?.dataUrl || '',
      }),
    });
    closeDialog('receiptModal');
    await loadAll();
    toast(`Lançamento salvo: ${merchant} · ${formatMoney(amountCents)}`);
  } catch (error) {
    errorEl.textContent = error.message;
  }
}

function bindEvents() {
  $$('.nav-btn[data-view]').forEach((button) => button.addEventListener('click', () => showView(button.dataset.view)));
  $('#moreNavBtn')?.addEventListener('click', () => openDialog('moreModal'));
  $$('.open-receipt').forEach((button) => button.addEventListener('click', openReceipt));
  $('#receiptCameraInput').addEventListener('change', (event) => processReceiptFile(event.target.files?.[0]));
  $('#receiptFileInput').addEventListener('change', (event) => processReceiptFile(event.target.files?.[0]));
  const dropzone = $('#receiptDropzone');
  if (dropzone) {
    ['dragenter', 'dragover'].forEach((name) => dropzone.addEventListener(name, (event) => { event.preventDefault(); dropzone.classList.add('dragging'); }));
    ['dragleave', 'drop'].forEach((name) => dropzone.addEventListener(name, (event) => { event.preventDefault(); dropzone.classList.remove('dragging'); }));
    dropzone.addEventListener('drop', (event) => processReceiptFile(event.dataTransfer?.files?.[0]));
  }
  document.addEventListener('paste', (event) => {
    if (!$('#receiptModal')?.open) return;
    const file = [...(event.clipboardData?.files || [])][0];
    if (file) processReceiptFile(file);
  });
  $('#receiptChangeBtn').addEventListener('click', () => {
    state.receiptFile = null;
    state.receipt = null;
    $('#receiptCameraInput').value = '';
    $('#receiptFileInput').value = '';
    setReceiptStep('choose');
  });
  $('#receiptReviewForm').addEventListener('submit', saveReceipt);
  $('#showAllTransactionsBtn')?.addEventListener('click', () => {
    state.showAllTransactions = !state.showAllTransactions;
    renderMoney();
  });
  $$('.close-modal').forEach((button) => button.addEventListener('click', () => closeDialog(button.dataset.close)));
  $$('.template-chip').forEach((button) => button.addEventListener('click', () => openCapture(button.dataset.template)));
  bindOpenCaptureButtons();
  $('#sideCaptureBtn').addEventListener('click', () => openCapture());
  $('#captureFab').addEventListener('click', () => openCapture());
  $('#capDirection').addEventListener('change', toggleSplitFields);
  $('#captureForm').addEventListener('submit', handleCaptureSubmit);
  $('#workspaceSelect').addEventListener('change', (event) => switchWorkspace(event.target.value));
  $('#workspaceSelectMobile').addEventListener('change', (event) => switchWorkspace(event.target.value));
  $('#newWorkspaceBtn').addEventListener('click', () => openDialog('workspaceModal'));
  $('#searchInput').addEventListener('input', (event) => { state.search = event.target.value; renderPendencies(); });
  $$('#filterPills .filter-pill').forEach((button) => button.addEventListener('click', () => {
    state.filter = button.dataset.filter;
    $$('#filterPills .filter-pill').forEach((item) => item.classList.toggle('active', item === button));
    renderPendencies();
  }));

  document.addEventListener('click', async (event) => {
    if (event.target.closest('[data-receipt-link]')) return;
    const addRecord = event.target.closest('[data-add-record]');
    if (addRecord) { openRecordModal(addRecord.dataset.addRecord); return; }
    const editRecord = event.target.closest('[data-edit-record]');
    if (editRecord) { openRecordModal(editRecord.dataset.recordKind, editRecord.dataset.editRecord); return; }
    const deleteRecord = event.target.closest('[data-delete-record]');
    if (deleteRecord) {
      if (!confirm('Excluir este registro?')) return;
      try { await api(`/api/records/${deleteRecord.dataset.deleteRecord}`, { method: 'DELETE' }); await loadAll(); toast('Registro excluído.'); }
      catch (error) { toast(error.message); }
      return;
    }
    const recordAction = event.target.closest('[data-record-action]');
    if (recordAction) {
      const record = recordById(recordAction.dataset.recordId);
      if (record) await handleRecordAction(recordAction.dataset.recordAction, record);
      return;
    }
    const notificationItem = event.target.closest('[data-notification-id]');
    if (notificationItem) {
      const notification = state.notifications.find((item) => item.id === notificationItem.dataset.notificationId);
      if (!notification) return;
      try { await api(`/api/notifications/${notification.id}/read`, { method: 'PATCH', body: JSON.stringify({ read: true }) }); } catch {}
      closeDialog('notificationsModal');
      await loadAll();
      if (notification.data?.pendencyId) { openDetail(notification.data.pendencyId); return; }
      if (notification.data?.recordId) {
        const record = recordById(notification.data.recordId);
        const module = record ? moduleByKind(record.kind) : null;
        if (module) showView(module.section === 'financas' ? 'dinheiro' : module.section);
      }
      return;
    }
    const restore = event.target.closest('[data-restore]');
    if (restore) {
      event.stopPropagation();
      try {
        await api(`/api/pendencies/${restore.dataset.restore}`, { method: 'PATCH', body: JSON.stringify({ status: 'em_andamento' }) });
        await loadAll();
        toast('Pendência reaberta.');
      } catch (error) { toast(error.message); }
      return;
    }
    const copy = event.target.closest('[data-copy]');
    if (copy) {
      try { await navigator.clipboard.writeText(copy.dataset.copy); toast('Código copiado.'); }
      catch { toast(copy.dataset.copy); }
      return;
    }
    const selectWorkspace = event.target.closest('[data-select-workspace]');
    if (selectWorkspace) {
      await switchWorkspace(selectWorkspace.dataset.selectWorkspace);
      showView('hoje');
      return;
    }
    const opener = event.target.closest('[data-open]');
    if (opener) openDetail(opener.dataset.open);
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && event.target.matches?.('[data-open]')) openDetail(event.target.dataset.open);
  });

  $('#workspaceForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    try {
      const data = await api('/api/workspaces', { method: 'POST', body: JSON.stringify({ name: $('#wsName').value.trim(), type: $('#wsType').value }) });
      state.workspaces.push(data.workspace);
      closeDialog('workspaceModal');
      await switchWorkspace(data.workspace.id);
      toast('Espaço criado.');
    } catch (error) { $('#workspaceError').textContent = error.message; }
  });

  $('#memberForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    try {
      await api(`/api/workspaces/${state.workspaceId}/members`, {
        method: 'POST',
        body: JSON.stringify({ name: $('#memberName').value.trim(), email: $('#memberEmail').value.trim(), role: $('#memberRole').value }),
      });
      await loadWorkspaces();
      await loadAll();
      event.target.reset();
      toast('Pessoa adicionada ou convite criado.');
    } catch (error) { toast(error.message); }
  });

  $('#joinForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    try {
      const data = await api('/api/workspaces/join', { method: 'POST', body: JSON.stringify({ code: $('#joinCode').value.trim() }) });
      await loadWorkspaces();
      await switchWorkspace(data.workspace.id);
      toast('Você entrou no espaço.');
    } catch (error) { toast(error.message); }
  });

  $('#seedCompleteBtn')?.addEventListener('click', async () => {
    if (!confirm('Criar registros de exemplo em todos os módulos do espaço atual?')) return;
    try {
      await seedCompleteExamples();
      await loadAll();
      toast('Exemplos completos criados. Explore Finanças, Casa, Negócio e Vida.');
      showView('dinheiro');
    } catch (error) { toast(error.message); }
  });

  $('#seedBtn').addEventListener('click', async () => {
    if (!confirm('Adicionar pendências de exemplo ao espaço atual?')) return;
    try {
      const data = await api(`/api/workspaces/${state.workspaceId}/seed`, { method: 'POST', body: JSON.stringify({ today: todayLocal() }) });
      await loadAll();
      showView('hoje');
      toast(`${data.created} pendências de exemplo criadas.`);
    } catch (error) { toast(error.message); }
  });

  $('#exportJsonBtn').addEventListener('click', async () => {
    const response = await fetch(`/api/export?workspaceId=${encodeURIComponent(state.workspaceId)}&format=json`, { headers: { authorization: `Bearer ${state.token}` } });
    if (!response.ok) return toast('Não consegui exportar agora.');
    downloadBlob(await response.blob(), 'hoje-export.json');
  });
  $('#exportCsvBtn').addEventListener('click', async () => {
    const response = await fetch(`/api/export?workspaceId=${encodeURIComponent(state.workspaceId)}&format=csv`, { headers: { authorization: `Bearer ${state.token}` } });
    if (!response.ok) return toast('Não consegui exportar agora.');
    downloadBlob(await response.blob(), 'hoje-pendencias.csv');
  });

  $('#importFile').addEventListener('change', async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const rows = normalizedRows(parseCsv(text)).map((row) => ({
        title: row.titulo || row.title || row.nome || row.descricao,
        notes: row.notas || row.notes || row.observacoes || '',
        category: row.categoria || row.category || 'Importado',
        dueAt: row.vencimento || row.data || row.prazo || '',
        amountCents: row.valor_centavos ? Number(row.valor_centavos) : parseMoney(row.valor || row.amount),
        direction: row.tipo_financeiro || row.direction || 'nenhum',
        responsibleName: row.responsavel || row.responsible || '',
        waitingFor: row.aguardando || row.waitingfor || '',
        status: row.status || 'nova',
      })).filter((row) => row.title);
      const data = await api('/api/import', { method: 'POST', body: JSON.stringify({ workspaceId: state.workspaceId, rows }) });
      await loadAll();
      toast(`${data.created} pendências importadas.${data.errors?.length ? ` ${data.errors.length} linha(s) com erro.` : ''}`);
    } catch (error) {
      toast(error.message || 'Não consegui importar o arquivo.');
    } finally {
      event.target.value = '';
    }
  });

  $('#newTransactionBtn').addEventListener('click', () => {
    $('#txPendency').innerHTML = '<option value="">Sem pendência vinculada</option>' + state.pendencies
      .filter((item) => isActive(item) && item.direction !== 'nenhum')
      .map((item) => `<option value="${item.id}">${escapeHtml(item.title)}${item.amountCents ? ` · ${formatMoney(item.amountCents)}` : ''}</option>`).join('');
    $('#txDate').value = todayLocal();
    $('#txPaidBy').value = state.user?.name || '';
    $('#txAccount').innerHTML = '<option value="">Sem conta vinculada</option>' + recordsOf('account').map((item) => `<option value="${item.id}">${escapeHtml(item.title)}</option>`).join('');
    openDialog('transactionModal');
  });

  $('#transactionForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    try {
      await api('/api/transactions', {
        method: 'POST',
        body: JSON.stringify({
          workspaceId: state.workspaceId,
          pendencyId: $('#txPendency').value || null,
          title: $('#txTitle').value.trim(),
          kind: $('#txKind').value,
          amountCents: parseMoney($('#txAmount').value),
          method: $('#txMethod').value,
          date: $('#txDate').value,
          paidByName: $('#txPaidBy').value.trim(),
          category: $('#txCategory').value.trim(),
          accountId: $('#txAccount').value,
          completePendency: $('#txComplete').checked,
        }),
      });
      closeDialog('transactionModal');
      await loadAll();
      toast('Lançamento registrado.');
    } catch (error) { $('#txError').textContent = error.message; }
  });

  buildModuleShells();

  $('#recordForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const editing = state.recordEditing;
    if (!editing?.kind) return;
    const module = moduleByKind(editing.kind);
    const record = editing.id ? recordById(editing.id) : null;
    const data = record ? { ...record.data } : {};
    $('#recordError').textContent = '';
    try {
      for (const field of module.fields) {
        const element = $(`[data-record-field="${field.key}"]`);
        if (!element) continue;
        if (field.type === 'file') {
          const file = await fileToData(element.files?.[0]);
          if (file) { data.fileDataUrl = file.dataUrl; data.fileName = file.name; }
        } else if (field.type === 'checkbox') {
          data[field.key] = element.checked;
        } else if (field.type === 'money') {
          data[field.key] = parseMoney(element.value);
        } else if (field.type === 'number') {
          data[field.key] = element.value.trim() === '' ? '' : parsePercent(element.value);
        } else {
          data[field.key] = element.value.trim();
        }
      }
      if (record) await api(`/api/records/${record.id}`, { method: 'PATCH', body: JSON.stringify({ data }) });
      else await api('/api/records', { method: 'POST', body: JSON.stringify({ workspaceId: state.workspaceId, kind: editing.kind, data }) });
      closeDialog('recordModal');
      await loadAll();
      toast(record ? 'Registro atualizado.' : 'Registro criado.');
    } catch (error) {
      $('#recordError').textContent = error.message;
    }
  });

  const openNotifications = async () => { renderNotifications(); openDialog('notificationsModal'); };
  $('#notificationsBtn')?.addEventListener('click', openNotifications);
  $('#mobileNotificationsBtn')?.addEventListener('click', openNotifications);
  $('#refreshNotificationsBtn').addEventListener('click', async () => { await loadAll(); renderNotifications(); });
  $('#markAllReadBtn').addEventListener('click', async () => {
    try { await api('/api/notifications/read-all', { method: 'POST', body: JSON.stringify({ workspaceId: state.workspaceId }) }); await loadAll(); renderNotifications(); }
    catch (error) { toast(error.message); }
  });

  const openSearch = () => { openDialog('searchModal'); setTimeout(() => $('#globalSearchInput').focus(), 60); };
  $('#searchBtn')?.addEventListener('click', openSearch);
  $('#mobileSearchBtn')?.addEventListener('click', openSearch);
  let searchTimer = null;
  $('#globalSearchInput').addEventListener('input', (event) => {
    clearTimeout(searchTimer);
    const query = event.target.value.trim();
    searchTimer = setTimeout(async () => {
      const box = $('#searchResults');
      if (query.length < 2) { box.innerHTML = '<div class="empty-state">Digite pelo menos 2 letras.</div>'; return; }
      try {
        const data = await api(`/api/search?workspaceId=${encodeURIComponent(state.workspaceId)}&q=${encodeURIComponent(query)}`);
        box.innerHTML = data.results?.length ? data.results.map((item) => `
          <button class="mini-item search-result" data-search-type="${item.type}" data-search-id="${item.id}" data-search-kind="${item.kind || ''}" type="button" style="text-align:left;width:100%">
            <span><strong>${escapeHtml(item.title)}</strong><br><span class="muted">${escapeHtml(item.subtitle || item.kind || item.type)}</span></span>
            <span class="badge gray">${escapeHtml(item.type)}</span>
          </button>`).join('') : '<div class="empty-state">Nada encontrado para essa busca.</div>';
      } catch (error) { box.innerHTML = `<div class="empty-state">${escapeHtml(error.message)}</div>`; }
    }, 250);
  });
  $('#searchResults').addEventListener('click', async (event) => {
    const item = event.target.closest('[data-search-type]');
    if (!item) return;
    closeDialog('searchModal');
    if (item.dataset.searchType === 'pendency') { openDetail(item.dataset.searchId); return; }
    if (item.dataset.searchType === 'record') {
      const module = moduleByKind(item.dataset.searchKind);
      if (module) showView(module.section === 'financas' ? 'dinheiro' : module.section);
      else showView('hoje');
      return;
    }
    showView('dinheiro');
  });

  $('#simulateDebtBtn').addEventListener('click', async () => {
    const box = $('#debtSimResult');
    try {
      const data = await api('/api/finance/simulate-debt', {
        method: 'POST',
        body: JSON.stringify({ workspaceId: state.workspaceId, extraCents: parseMoney($('#debtExtra').value), strategy: $('#debtStrategy').value }),
      });
      const result = data.result;
      const names = Object.fromEntries(recordsOf('debt').map((item) => [item.id, item.title]));
      const payoffRows = Object.entries(result.payoff || {}).map(([id, month]) => `<div class="activity-row"><span>${escapeHtml(names[id] || id)}</span><strong>${month ? `${month} meses` : 'não quita no prazo'}</strong></div>`).join('');
      box.innerHTML = result.feasible
        ? `<strong>Quitação em ${result.months} meses</strong> pagando ${formatMoney(result.monthlyBudgetCents)}/mês. Juros estimados: ${formatMoney(result.totalInterestCents)}.`
        : `<strong>Não quita em 600 meses</strong> com ${formatMoney(result.monthlyBudgetCents)}/mês — revise saldo, juros ou aporte.`;
      if (payoffRows) box.innerHTML += payoffRows;
    } catch (error) { box.textContent = error.message; }
  });

  const investmentBody = () => ({
    amountCents: parseMoney($('#invAmount').value),
    months: Math.trunc(Number($('#invMonths').value) || 12),
    cdiPercentYear: parsePercent($('#invCdi').value),
    selicPercentYear: parsePercent($('#invSelic').value),
    ipcaPercentYear: parsePercent($('#invIpca').value),
    ipcaSpreadPercentYear: parsePercent($('#invSpread').value),
  });
  const productLabels = { cdbDiario: 'CDB liquidez diária', tesouroSelic: 'Tesouro Selic', lciLca: 'LCI/LCA', tesouroIpca: 'Tesouro IPCA+' };
  $('#simulateInvestmentBtn').addEventListener('click', async () => {
    const box = $('#invSimResult');
    try {
      const inputs = investmentBody();
      const data = await api('/api/finance/simulate-investment', { method: 'POST', body: JSON.stringify(inputs) });
      state.lastInvestment = { inputs, result: data.simulation };
      const rows = Object.entries(data.simulation.products)
        .sort((a, b) => b[1].netFinalCents - a[1].netFinalCents)
        .map(([key, item]) => `<div class="activity-row"><span><strong>${productLabels[key] || key}</strong><br><small class="muted">${escapeHtml(item.guarantee)}</small></span><span>${formatMoney(item.netFinalCents)}<br><small class="muted">lucro líquido ${formatMoney(item.netProfitCents)}</small></span></div>`)
        .join('');
      box.innerHTML = `<strong>${formatMoney(data.simulation.principalCents)} em ${data.simulation.months} meses</strong> (IR de ${data.simulation.taxPercent}% quando aplicável):${rows}`;
    } catch (error) { box.textContent = error.message; }
  });
  $('#saveInvestmentBtn').addEventListener('click', async () => {
    if (!state.lastInvestment) { $('#simulateInvestmentBtn').click(); return; }
    const { inputs, result } = state.lastInvestment;
    const top = Object.entries(result.products).sort((a, b) => b[1].netFinalCents - a[1].netFinalCents)[0];
    try {
      await api('/api/records', {
        method: 'POST',
        body: JSON.stringify({
          workspaceId: state.workspaceId,
          kind: 'investment_simulation',
          data: {
            title: `Simulação ${formatMoney(inputs.amountCents)} em ${inputs.months}m`,
            ...inputs,
            topProduct: top?.[0] || '',
            topProductLabel: top ? (productLabels[top[0]] || top[0]) : '',
            topNetCents: top?.[1]?.netFinalCents || 0,
          },
        }),
      });
      await loadAll();
      toast('Simulação salva em Finanças.');
    } catch (error) { toast(error.message); }
  });

  $('#simulatePricingBtn').addEventListener('click', async () => {
    const box = $('#pricingResult');
    try {
      const data = await api('/api/business/pricing', {
        method: 'POST',
        body: JSON.stringify({
          costCents: parseMoney($('#priceCost').value),
          taxPercent: parsePercent($('#priceTax').value),
          channelFeePercent: parsePercent($('#priceFee').value),
          desiredMarginPercent: parsePercent($('#priceMargin').value),
        }),
      });
      const pricing = data.pricing;
      box.innerHTML = pricing.feasible
        ? `<strong>Preço sugerido: ${formatMoney(pricing.suggestedPriceCents)}</strong><br>Impostos ${formatMoney(pricing.taxCents)} · taxa do canal ${formatMoney(pricing.feeCents)} · sua margem ${formatMoney(pricing.marginCents)}.`
        : 'Impostos + canal + margem somam 100% ou mais: ajuste os percentuais.';
    } catch (error) { box.textContent = error.message; }
  });

  $('#saveWorkspaceSettingsBtn').addEventListener('click', async () => {
    try {
      await api(`/api/workspaces/${state.workspaceId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          settings: {
            budgetRule: $('#workspaceBudgetRule').value,
            reviewDay: $('#workspaceReviewDay').value,
            digestTime: $('#workspaceDigestTime').value,
          },
        }),
      });
      await loadWorkspaces();
      toast('Configurações salvas.');
    } catch (error) { toast(error.message); }
  });

  $('#importRecordsFile').addEventListener('change', async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const kind = $('#importKind').value;
    const module = moduleByKind(kind);
    try {
      const text = await file.text();
      const preferredMoney = ['amountCents', 'totalCents', 'balanceCents', 'limitCents', 'targetCents', 'costCents', 'priceCents', 'unitPriceCents', 'estimatedCents', 'monthlyCents', 'budgetCents'].find((key) => module.fields.some((field) => field.key === key));
      const rows = normalizedRows(parseCsv(text)).map((row) => {
        const output = {};
        for (const [key, value] of Object.entries(row)) {
          if (['valor', 'amount', 'value'].includes(key)) {
            if (preferredMoney) output[preferredMoney] = parseMoney(value);
          } else if (key.endsWith('_centavos')) {
            output[`${key.slice(0, -9)}Cents`] = Number(value) || 0;
            output[key] = value;
          } else if (module.fields.some((field) => field.key === key)) {
            const field = module.fields.find((item) => item.key === key);
            output[key] = field.type === 'money' ? parseMoney(value) : field.type === 'number' ? parsePercent(value) : value;
          } else if (key === 'vencimento' || key === 'data') {
            const dateField = module.fields.find((field) => field.type === 'date');
            if (dateField) output[dateField.key] = value;
          }
        }
        const titleValue = row.titulo || row.title || row.nome || row.name || '';
        if (titleValue) { output.title = titleValue; output.name = titleValue; }
        return output;
      }).filter((row) => row.title || row.name);
      const data = await api('/api/import-records', { method: 'POST', body: JSON.stringify({ workspaceId: state.workspaceId, kind, rows }) });
      await loadAll();
      toast(`${data.created} registro(s) importados em ${module.title}.${data.errors?.length ? ` ${data.errors.length} linha(s) com erro.` : ''}`);
    } catch (error) {
      toast(error.message || 'Não consegui importar.');
    } finally {
      event.target.value = '';
    }
  });

  const exportRecords = async (format) => {
    const kind = $('#importKind').value;
    const response = await fetch(`/api/export-records?workspaceId=${encodeURIComponent(state.workspaceId)}&kind=${encodeURIComponent(kind)}&format=${format}`, { headers: { authorization: `Bearer ${state.token}` } });
    if (!response.ok) return toast('Não consegui exportar agora.');
    downloadBlob(await response.blob(), format === 'csv' ? `${kind}.csv` : `${kind}.json`);
  };
  $('#exportRecordsJsonBtn').addEventListener('click', () => exportRecords('json'));
  $('#exportRecordsCsvBtn').addEventListener('click', () => exportRecords('csv'));

  const logout = () => {
    setToken('');
    state.user = null;
    closeDialog('moreModal');
    $('#appView').hidden = true;
    $('#authView').hidden = false;
  };
  $('#logoutBtn').addEventListener('click', logout);
  $('#mobileLogoutBtn')?.addEventListener('click', logout);

  window.addEventListener('online', () => flushOutbox(true));
}

function setAuthMode(mode) {
  state.authMode = mode;
  const isRegister = mode === 'register';
  $('#authNameWrap').style.display = isRegister ? '' : 'none';
  $('#authName').required = isRegister;
  $('#authSubmit').textContent = isRegister ? 'Criar conta' : 'Entrar';
  $('#authModeBtn').textContent = isRegister ? 'Já tenho conta' : 'Criar conta';
  $('#authPassword').autocomplete = isRegister ? 'new-password' : 'current-password';
  $('#authError').textContent = '';
}

function bindAuth() {
  setAuthMode('register');
  $('#authModeBtn').addEventListener('click', () => setAuthMode(state.authMode === 'register' ? 'login' : 'register'));
  $('#demoBtn').addEventListener('click', async () => {
    $('#authError').textContent = '';
    try {
      const data = await api('/api/auth/demo', { method: 'POST', body: '{}' });
      await finishAuth(data);
      if (!state.pendencies.length && state.workspaceId) {
        try {
          const seeded = await api(`/api/workspaces/${state.workspaceId}/seed`, { method: 'POST', body: JSON.stringify({ today: todayLocal() }) });
          if (seeded.created) await loadAll();
        } catch (seedError) {
          toast(seedError.message || 'Demonstração aberta, mas os exemplos não carregaram.');
          return;
        }
      }
      toast('Demonstração pronta. Explore o Hoje.');
    } catch (error) { $('#authError').textContent = error.message; }
  });
  $('#authForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    $('#authError').textContent = '';
    const endpoint = state.authMode === 'register' ? '/api/auth/register' : '/api/auth/login';
    try {
      const data = await api(endpoint, {
        method: 'POST',
        body: JSON.stringify({
          name: $('#authName').value.trim(),
          email: $('#authEmail').value.trim(),
          password: $('#authPassword').value,
        }),
      });
      await finishAuth(data);
      if (!state.pendencies.length) toast('Conta criada. Capture a primeira pendência ou carregue dados de exemplo.');
    } catch (error) { $('#authError').textContent = error.message; }
  });
}

async function init() {
  bindAuth();
  bindEvents();
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }
  if (state.token) {
    try { await enterExistingSession(); return; }
    catch { setToken(''); }
  }
  $('#authView').hidden = false;
  $('#appView').hidden = true;
}

init();
