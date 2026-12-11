# Hoje — Sistema completo de pendências, finanças e dia a dia

Web/PWA para casa, família, grupos, eventos e pequenos negócios. O centro continua
a **pendência compartilhada** (dono, prazo, aguardando quem, valor, checklist,
documentos e histórico), agora com módulos completos de finanças, casa, negócio e
vida pessoal sobre a mesma base.

> Nenhuma pendência sem dono, prazo, próximo passo e histórico.

## Rodar

Requisito: Node.js 20+ (SQLite usa `node:sqlite`, embutido). Sem `npm install`.

```bash
npm start
```

Abra <http://localhost:3000> e toque em **Usar demonstração**. Em
**Compartilhados**, use **Dados de exemplo** (pendências) ou **Exemplos completos**
(registros em todos os módulos).

Testes:

```bash
npm test
```

O banco SQLite é criado automaticamente em `data/db.db` (+ WAL). Se existir um
`data/db.json` do MVP antigo e o SQLite estiver vazio, ele é migrado
automaticamente na primeira subida (o JSON original fica como backup local).
Variáveis: `PORT`, `DATABASE_FILE` (ou `DATA_FILE` legado).

## Arquitetura

```text
server.js          API HTTP + estáticos (somente stdlib do Node)
lib/store.js       SQLite (WAL): users, sessions, workspaces, pendencies,
                   transactions, activities, records, notifications
lib/domain.js      regras puras: recorrência, rateio, dashboards, simuladores
lib/receipts.js    leitura de recibo por IA (Anthropic), normalização e análise
public/app.js      PWA: telas, módulos genéricos, simuladores, offline
public/index.html / styles.css
tests/             domínio + API ponta a ponta (servidor temporário)
```

Persistência relacional com payload JSON por entidade (`data`), índices por
workspace/status/data e escrita transacional. Valores monetários são sempre
**centavos inteiros de BRL**.

## Funcionalidades

### Núcleo

- Conta, login e demonstração; sessões com token hasheado (30 dias).
- Espaços casa/negócio/grupo com membros por e-mail (convite pendente vinculado
  ao criar conta), código de entrada e papéis owner/admin/editor/viewer.
- Pendências com status, responsável, aguardando quem + WhatsApp, prazo,
  recorrência diária/semanal/mensal, checklist, anexos, histórico e mensagens
  prontas para WhatsApp.
- Captura rápida por modelos, busca e filtros, fila offline no aparelho e PWA.
- Notificações internas geradas de atrasos, espera longa, documentos vencendo,
  estoque mínimo, metas, pets, follow-ups e eventos — com badge, leitura e
  “marcar tudo como lido”.
- Busca global em pendências, registros e lançamentos.
- Configurações do espaço: regra de orçamento, dia de revisão e horário do resumo.
- Exportação JSON/CSV do espaço e por módulo; importação CSV de pendências e de
  registros de qualquer módulo.

### Finanças

- Contas/carteiras com saldo inicial + movimentos; lançamentos com categoria e
  conta vinculadas; fluxo de caixa mensal.
- Orçamentos por categoria/grupo (essencial, estilo de vida, futuro) com gasto
  realizado e percentual.
- Metas/caixinhas com objetivo, guardado, aporte mensal sugerido, prazo e aporte
  rápido (gera lançamento).
- Dívidas com saldo, juros % a.m., mínimo, parcelas e pagamento rápido; simulador
  de quitação avalanche × bola de neve com juros estimados e mês de quitação.
- Cartões (limite, fechamento, vencimento) e parcelas via pendências.
- Simulador **onde guardar**: CDB diário, Tesouro Selic, LCI/LCA e Tesouro IPCA+
  com IR regressivo, FGC e garantia — com opção de salvar a simulação.
- Assinaturas com total mensal/anual; detector de apostas/bets (30 dias);
  lista de espera 48h para compras por impulso.
- Contas essenciais com histórico, detecção de valor fora do padrão (≥30% acima
  da mediana recente), pendência de conferência e dossiê de contestação.

### Casa

- Lista de compras e despensa com validade, mínimo e estimativa de custo.
- Tarefas/áreas com responsável e recorrência; manutenção com status do pedido
  à conclusão e orçamento.
- Pets com perfil e cuidados (vacina, remédio, consulta, exame) com lembretes.

### Negócio

- Clientes, fornecedores, oportunidades (pipeline, probabilidade, follow-up),
  orçamentos com itens/validade e conversão em conta a receber.
- Produtos/estoque com custo, preço, mínimo, validade, entradas/saídas e
  movimentações; pedidos que baixam estoque (e devolvem ao cancelar/excluir).
- Calculadora de preço com impostos, taxa de canal e margem desejada.
- Equipe: escalas, banco de horas, uniformes/EPIs; fluxo a receber com aging.

### Vida

- Eventos/viagens com orçamento, convidados/RSVP, acompanhantes, restrições e
  roteiro dia a dia.
- Estudos: matérias, sessões com revisões e questões, “não consegui hoje”
  reagenda para amanhã; livros em leitura.
- Treinos/corrida, medidas corporais, hábitos com check-in diário.
- Decisões comparadas com opções, preço, prós/contras, nota e destaque da melhor.

### Documentos

- Documentos faltando (checklist de pendências) e arquivos anexados.
- Registro de documentos com titular, categoria, validade, localização e arquivo.

## Recibo por foto

Em **Escanear recibo** (barra lateral, Hoje, Finanças ou botão flutuante no
celular), o usuário tira/envia a foto do cupom, NFC-e, NF-e, recibo ou fatura —
ou arrasta/cola o arquivo. No navegador, fotos são reduzidas (máx. 2000px,
JPEG) antes do envio; PDF vai direto (até 5 MB).

**Com `ANTHROPIC_API_KEY` configurada**, o servidor chama a Anthropic
(modelo em `RECEIPT_AI_MODEL`, padrão `claude-sonnet-5-5`) com uso obrigatório
da ferramenta `registrar_recibo` e devolve estabelecimento, CNPJ, data, total,
desconto, forma de pagamento, chave de acesso, categoria e até 40 itens.
A tela de conferência mostra a foto, esses dados editáveis, a tabela de itens,
análises automáticas (duplicado pela chave ou valor+data+loja, soma dos itens
que não fecha, impacto no orçamento da categoria, média do estabelecimento e
parcelamento) e permite vincular a uma pendência a pagar já marcando-a como
concluída. Ao salvar, cria o lançamento com a foto anexada; o recibo aparece
em **Documentos** e no link “ver recibo” do lançamento.

**Sem chave** (ou se a leitura falhar), o scan devolve `aiConfigured:false`:
a conferência abre em branco com aviso, você preenche manualmente e a foto é
salva do mesmo jeito. Nada é inventado pelo sistema.

Configuração: crie um arquivo `.env` na raiz a partir de `.env.example`
(o servidor lê o `.env` sem dependências e não sobrescreve variáveis já
existentes no ambiente):

```text
ANTHROPIC_API_KEY=sk-ant-...
RECEIPT_AI_MODEL=claude-sonnet-5-5
```

Rotas novas: `GET /api/receipts/status`, `POST /api/receipts/scan`,
`POST /api/receipts`, `GET /api/transactions/:id/receipt`.

## API principal

Auth/workspaces/pendências/transações como no MVP, acrescido de:

- `GET/POST /api/records`, `GET/PATCH/DELETE /api/records/:id`
- `GET /api/finance/dashboard`, `/api/business/dashboard`, `/api/life/dashboard`
- `POST /api/finance/simulate-debt`, `POST /api/finance/simulate-investment`
- `POST /api/finance/goals/:id/contribute`, `POST /api/finance/debts/:id/pay`
- `POST /api/business/pricing`, `POST /api/business/stock-move`,
  `POST /api/business/quotes/:id/convert`
- `GET /api/notifications`, `POST /api/notifications/generate`,
  `POST /api/notifications/read-all`, `PATCH /api/notifications/:id/read`
- `GET /api/search`, `POST /api/import-records`, `GET /api/export-records`
- `GET /api/receipts/status`, `POST /api/receipts/scan`, `POST /api/receipts`,
  `GET /api/transactions/:id/receipt`

## Limites honestos

- SQLite em servidor único (não é multi-instância); para escalar horizontalmente,
  migrar as tabelas para PostgreSQL mantendo o mesmo domínio.
- Notificações são internas ao app (tela Hoje + central de avisos). Push, e-mail
  e envio automático de WhatsApp exigem provedor/fila externa e não estão ligados;
  o WhatsApp funciona por link com mensagem pronta.
- Sem Open Finance/banco conectado ou transcrição de áudio. A leitura de recibo
  por IA é opcional (sem chave, o fluxo é manual com a foto salva).
- Registros de módulo guardam payload JSON validado por tipo no servidor; itens
  compostos (orçamento, pedido) usam linhas de texto estruturadas
  (`descrição | qtd | preço`) em vez de editor visual de grade.
- Token no navegador (`localStorage` + cookie para downloads): antes de produção
  pública, endurecer sessão/CSRF, backups e rotina de LGPD.

## Próximas evoluções naturais

1. Fila de jobs para push/e-mail/WhatsApp oficial (resumo diário e escalonamento).
2. OCR local de boleto/nota com confirmação; importação de planilha com mapeamento visual.
3. Open Finance (leitura) para importar lançamentos e detectar assinaturas/bets real.
4. Editor visual de itens em orçamentos/pedidos e relatórios PDF para compartilhar.
