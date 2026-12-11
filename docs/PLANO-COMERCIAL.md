# Hoje — Plano comercial v1

## Decisão de posicionamento

O Hoje não será vendido como “mais um app de finanças”. Será vendido como um
**copiloto operacional** para a vida e o pequeno negócio:

> Foto vira lançamento. Planilha vira sistema. Cliente parado vira follow-up.
> Problema vira alerta antes de virar prejuízo.

O diferencial comercial é automação com conferência: o sistema reduz trabalho
manual, mas números e ações externas continuam validados por regras e aprovação
quando necessário.

## Público inicial

### Cliente pagante prioritário

MEIs e pequenos prestadores/comércios locais, com 1–5 pessoas, que hoje operam
entre WhatsApp, planilha, caderno e memória.

Dores que geram disposição a pagar:

- cliente que some depois do orçamento;
- fiado, atraso e cobrança constrangedora;
- recibos e despesas perdidos no celular;
- estoque mínimo descoberto tarde;
- contas, documentos e prazos sem responsável claro;
- horas perdidas alimentando planilhas.

### Público de aquisição

Famílias e grupos podem usar o núcleo gratuitamente. Isso gera indicação e
conteúdo de uso, mas a receita inicial deve vir do B2B2C operacional acima.

## Planos propostos para teste de preço

Valores de partida para piloto — devem ser testados com clientes reais, não
tratados como preço final de mercado.

| Plano | Preço mensal | Preço anual/mês | Limites iniciais |
|---|---:|---:|---|
| Teste/Pro trial | R$ 0 por 14 dias | — | 1 espaço, 2 usuários, 25 scans de IA |
| Essencial | R$ 19,90 | R$ 15,90 | 1 espaço, 3 usuários, 75 scans/mês |
| Pro | R$ 39,90 | R$ 31,90 | 3 espaços, 10 usuários, 400 scans/mês, automações completas |
| Equipe | R$ 79,90 | R$ 63,90 | 10 espaços, 25 usuários, 1.500 scans/mês, API/webhooks futuros |

Regras comerciais:

- 1 crédito de scan = 1 arquivo de recibo enviado (foto ou PDF). Falha de leitura
  da IA não consome crédito quando o arquivo é salvo manualmente.
- Trial de 14 dias no nível Pro, sem cartão, com 25 scans.
- Pix recorrente/cartão via provedor brasileiro (adapter único no código);
  cobrança manual assistida durante o piloto.
- Upgrade/downgrade por uso real de espaços, usuários e scans — nunca por
  “módulos escondidos” que o cliente já usa no dia a dia.

## O que entra em cada plano

### Grátis/Teste

- 1 espaço, pendências, dinheiro manual, documentos e compartilhamento básico.
- Alertas internos. Sem IA recorrente, sem webhooks.

### Essencial — operar sem planilha

- Tudo do Teste para 1 espaço/3 usuários.
- Recibos com foto salva, importação CSV, exportação, recorrências e lembretes.
- 75 scans de IA/mês.

### Pro — automação que trabalha

- Até 3 espaços/10 usuários e 400 scans/mês.
- Categorização, vínculo automático de pendências, detecção de duplicados e
  anomalias, resumos proativos e rascunhos de cobrança/follow-up.
- Dashboard de negócio, estoque, pipeline e relatórios para contador.

### Equipe

- Até 10 espaços/25 usuários e 1.500 scans/mês.
- API/webhooks, relatórios avançados e suporte prioritário.
- White-label apenas como fase posterior, após repetição comprovada.

## Arquitetura SaaS alvo

```text
PWA (front-end atual)
        |
API do produto (contratos atuais)
        |
PostgreSQL (multi-tenant por workspace)
        |
Fila de jobs ---> Python Automation Worker
                    OCR/PDF, planilhas, categorização,
                    análises, resumos e rascunhos de IA
        |
Provedor de IA / provedores de pagamento / e-mail
```

Princípios:

- O front-end muda pouco; contratos da API e testes atuais são a especificação.
- Cálculos financeiros e validações são determinísticos. IA extrai, classifica,
  resume e sugere; baixa confiança ou valor alto volta para aprovação.
- Toda automação é idempotente, auditável e consome créditos de forma registrada.
- Segredos só no ambiente; chave de IA nunca vai para o navegador.

## Fases comerciais

### Fase 0 — Piloto pago (30 dias)

Objetivo: provar disposição a pagar antes de construir a plataforma completa.

- 3–10 clientes MEI/prestadores entrevistados e acompanhados de perto.
- Deploy único com backup diário testado; cobrança manual assistida.
- Medir tempo economizado, scans utilizados, erros de leitura e suporte por cliente.
- Critério de avanço: pelo menos 3 clientes pagando e usando toda semana.

### Fase 1 — SaaS self-service

- PostgreSQL, migrações, backups/PITR e restauração testada.
- E-mail verificado, recuperação de senha, sessões endurecidas e rate limiting.
- Assinatura, webhooks idempotentes, status de inadimplência e grace period.
- Painel administrativo mínimo, quotas por plano e trilha de auditoria.
- LGPD: exportação completa, exclusão de conta/espaço e retenção documentada.
- CI com `npm test`, deploy automatizado, logs/erros e alerta de disponibilidade.

### Fase 2 — Python Automation Worker

- Fila assíncrona para recibos, importações e análises; nada de bloquear a API.
- Extração com IA + OCR/documentos quando necessário, sempre com confiança.
- Categorização por regras do workspace, deduplicação e sugestão de vínculo.
- Briefing diário, follow-ups rascunhados, alertas de orçamento/estoque/prazos.
- Medição de custo por scan e margem por plano desde o primeiro dia.

### Fase 3 — Crescimento

- Landing page por segmento (prestador, loja, família) e onboarding por modelo.
- Portal para contador; API/webhooks; indicações entre clientes.
- White-label somente quando houver demanda repetida e suporte operacional.

## Métricas-guia do piloto

- Ativação: criou espaço + 3 pendências + 1 automação em até 7 dias.
- Tempo até o primeiro valor: primeiro recibo/cobrança/estoque resolvido pela automação.
- Retenção: uso semanal após 4 semanas.
- Conversão: trial → pago.
- Suporte: chamados e minutos por cliente/mês.
- Margem de IA: custo de scans por cliente versus receita do plano.

## Riscos e mitigação

- **Custo de IA maior que a assinatura:** créditos, limite por arquivo, cache de
  deduplicação e fallback manual sem cobrança.
- **Erro de automação virar prejuízo:** confiança, aprovação por valor/ação e auditoria.
- **Suporte virar consultoria gratuita:** onboarding por modelo e limites claros por plano.
- **Concorrentes gratuitos de banco:** vender operação do negócio/dia a dia, não saldo.
- **Dados financeiros sensíveis:** isolamento por tenant, testes de permissão,
  backup criptografado, retenção mínima e resposta a incidentes.

## Decisões para aprovar agora

1. Público pagante inicial: MEIs/prestadores locais.
2. Preços de teste: Essencial R$ 19,90; Pro R$ 39,90; Equipe R$ 79,90 (anual com desconto).
3. Piloto pago antes do SaaS completo; Python entra como worker na Fase 2.

