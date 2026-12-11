# Hoje — Piloto pago Fase 0 (30 dias)

Objetivo: provar que MEIs/pequenos negócios pagam pelo copiloto operacional —
antes de construir cobrança self-service, PostgreSQL ou o worker Python.

Critério de avanço (dia 30): **≥3 clientes pagando, usando toda semana, com pelo
menos 1 automação por cliente (recibo, follow-up, cobrança ou alerta) e suporte
≤30 min/cliente/semana.**

## 1. Oferta do piloto

Texto-base de oferta (adaptar ao segmento):

> Estou selecionando 5 negócios para testar por 30 dias um copiloto que tira o
> trabalho da planilha e do WhatsApp: foto do recibo vira lançamento, cliente
> parado vira follow-up e conta atrasada vira alerta. Inclui implantação
> acompanhada de 45 min, importação da sua planilha atual e 1 automação
> escolhida com você. Preço de piloto: **R$ 29,90 no primeiro mês** (depois
> R$ 39,90 no plano Pro), sem fidelidade.

Inclui no piloto:

- [ ] 1 espaço do negócio + convites da equipe.
- [ ] Implantação de 45 min: cadastros, categorias, 1 planilha importada.
- [ ] 1 automação principal escolhida: recibos, cobrança/follow-up ou alertas.
- [ ] 2 usuários incluídos; scans de IA limitados a 100 no piloto.
- [ ] Suporte em horário comercial, resposta em até 1 dia útil.
- [ ] Revisão semanal de 15 min com métricas simples.

Não inclui: integração bancária, envio automático de mensagens, customizações
fora do escopo, suporte fora do horário comercial.

## 2. Quem abordar primeiro

Prioridade (dor visível e acessível):

1. Prestadores que vivem de orçamento (reforma, manutenção, eventos, serviços).
2. Lojas/comércios que vendem e cobram pelo WhatsApp.
3. MEIs com planilha bagunçada ou “caderno digital” improvisado.

Evitar no piloto: clínicas/laboratórios (LGPD pesada), restaurantes de delivery
(operação própria), quem só quer “um app de controle pessoal grátis”.

## 3. Roteiro de descoberta (20 min)

1. “Onde o WhatsApp/planilha te faz perder dinheiro ou tempo hoje?”
2. “Me mostra um orçamento/cliente parado e um fiado/cobrança pendente.”
3. “Como você sabe hoje o que vence, o que está atrasado e quem sumiu?”
4. “Se isso virasse alerta automático todo dia, quanto valeria por mês?”
5. “Quem mais precisa ver essas pendências junto com você?”

Fechar pedindo o piloto com data de implantação — não vender recurso abstrato.

Mensagens prontas:

- **Abertura:** “Oi, [nome]. Vi que você trabalha com [serviço] e está sempre
  entre orçamento, WhatsApp e cobrança. Estou testando uma ferramenta que
  transforma isso em pendências com dono, prazo e lembrete — e foto de recibo
  vira lançamento. Posso te mostrar em 15 min esta semana?”
- **Follow-up (dia 3):** “Consegui separar 2 vagas de piloto acompanhado.
  Quer que eu reserve uma demonstração com os seus próprios clientes?”
- **Quebra de objeção suporte:** “No piloto eu configuro com você e fico na
  revisão semanal. Se não economizar tempo em 30 dias, você cancela sem multa.”

## 4. Implantação do cliente (checklist 45 min)

- [ ] Conta/espaço criados; equipe convidada (nomes/e-mails).
- [ ] Modelo do segmento aplicado: prestador (clientes, pipeline, orçamentos,
      cobrança) ou comércio (produtos/estoque, pedidos, fiado).
- [ ] Categorias e contas/carteiras cadastradas.
- [ ] Importação da planilha atual (pendências ou registros) conferida.
- [ ] Automação principal ligada e testada com 1 caso real.
- [ ] Briefing diário entendido: atrasadas, hoje, aguardando quem.
- [ ] Primeiro valor entregue na sessão (cobrança enviada, recibo lançado ou
      estoque mínimo visível).

## 5. Cobrança assistida do piloto

Piloto é cobrado manualmente; o SaaS vem na Fase 1.

| Campo no controle do piloto | Uso |
|---|---|
| Cliente / negócio | identificação |
| E-mail da conta | acesso |
| Plano e preço | piloto R$ 29,90 → Pro R$ 39,90 |
| Próximo vencimento | dia fixo combinado |
| Status | trial / ativo / inadimplente / cancelado |
| Scans usados no mês | teto de 100 no piloto |
| Último contato / revisão | histórico de suporte |

Regras: período de graça de 7 dias após vencimento; sem pagamento, remover
créditos de IA e avisar com 3 dias de antecedência. Nada de bloquear dados do
cliente — exportação JSON sempre disponível.

## 6. Operação mínima (deploy/backup)

Servidor do piloto roda do repositório atual (`npm start`, porta definida por
`PORT`), com `.env` somente no servidor (nunca versionar).

Backup diário (também antes de qualquer mudança):

```bash
npm run backup
```

- Saída: `backups/hoje-AAAAMMDD-HHMMSS.db` (pasta ignorada pelo Git).
- Copiar o arquivo do dia para um segundo lugar (nuvem/disco externo).
- Nunca commitar `data/*.db*` nem `backups/`.

Restauração (ambiente de piloto, com o servidor parado):

1. Parar o processo (`Ctrl+C` no terminal do servidor).
2. Copiar o backup escolhido para `data/db.db`.
3. Apagar `data/db.db-wal` e `data/db.db-shm` antigos, se existirem.
4. Subir com `npm start` e testar `/api/health` + login de um cliente.
5. Fazer o simulacro 1 vez antes do primeiro cliente e repetir no dia 15.

## 7. Métricas semanais do piloto

Registrar por cliente, toda sexta:

- Ativou? (espaço + 3 pendências + 1 automação na primeira semana)
- Pendências concluídas na semana; atrasadas abertas.
- Recibos salvos; scans usados; % que precisou de correção manual.
- Cobranças/follow-ups enviados pelo sistema.
- Minutos de suporte; principal dúvida/pedido.
- Pagou no mês seguinte? (sinal mais importante)

Revisão dia 14: se <2 clientes ativarem, ajustar oferta/onboarding — não
construir recurso novo. Revisão dia 30: só avançar à Fase 1 com ≥3 pagantes
ativos semanais; senão, pivotar segmento ou oferta com base nas entrevistas.

## 8. Checklist de saída da Fase 0

- [ ] 3+ clientes pagando e usando toda semana.
- [ ] Custo de IA por cliente medido e menor que a margem do plano.
- [ ] Backup restaurado em simulacro com sucesso.
- [ ] Script de venda que funcionou repetido ≥3 vezes, documentado.
- [ ] Lista de pedidos recorrentes priorizada só com evidência de uso.
