# Deploy do piloto — Hoje

Duas opções suportadas para o piloto pago: **Docker Compose** (recomendado) ou
Node 24 + systemd em VPS. Em ambos, o banco SQLite fica em volume/pasta local e
o backup é arquivo único `hoje-*.db`.

## Antes de subir

- [ ] `npm test` verde na máquina de origem.
- [ ] Backup atual criado: `npm run backup`.
- [ ] `.env` só no servidor (nunca no Git), a partir de `.env.example`:
  - `ANTHROPIC_API_KEY=` (opcional; vazio = recibo manual com foto salva)
  - `RECEIPT_AI_MODEL=claude-sonnet-5-5`
  - `PORT=` é a porta pública do host no Compose; no systemd, a porta do Node.

## Opção A — Docker Compose

Pré-requisito: Docker Engine + Compose v2 no servidor.

```bash
git clone https://github.com/tardinnnn/finance.git hoje
cd hoje
cp .env.example .env        # ajustar PORT e chaves; .env é ignorado pelo Git
mkdir -p data backups
docker compose up -d --build
curl http://127.0.0.1:3000/api/health
docker compose logs -f hoje
```

- App: `http://SEU_SERVIDOR:3000` (atrás de HTTPS, ver abaixo).
- Dados: `./data/db.db` no host (volume). Backups: `./backups/`.
- Atualizar: `npm run backup` antes; depois `git pull && docker compose up -d --build`.
- Backup no container: `docker compose exec hoje npm run backup`.
- Parar/subir: `docker compose down` / `docker compose up -d`.

HTTPS público: coloque um reverse proxy (Caddy, exemplo em
`deploy/Caddyfile.example`) apontando `127.0.0.1:3000` e libere só 80/443 +
SSH no firewall. Não exponha a porta 3000 crua para clientes pagantes.

## Opção B — Node 24 + systemd (sem Docker)

Pré-requisitos: Node 24+, usuário `hoje`, Git.

```bash
sudo useradd -m -s /bin/bash hoje
sudo git clone https://github.com/tardinnnn/finance.git /opt/hoje
sudo chown -R hoje:hoje /opt/hoje
sudo -u hoje mkdir -p /opt/hoje/data /opt/hoje/backups
# criar /opt/hoje/.env a partir de .env.example (permissão 600, dono hoje)
sudo cp /opt/hoje/deploy/hoje.service /etc/systemd/system/hoje.service
sudo systemctl daemon-reload
sudo systemctl enable --now hoje
curl http://127.0.0.1:3000/api/health
sudo journalctl -u hoje -f
```

Atualizar: backup, `git pull` em `/opt/hoje`, `sudo systemctl restart hoje`.

## Backup e restauração

Agendar diariamente (cron do host ou `docker compose exec hoje npm run backup`)
e copied o arquivo do dia para outro local (disco externo/nuvem privada).
Retenção sugerida no piloto: 14 dias no servidor + 1 cópia externa semanal.

Restaurar (simulacro já validado em banco isolado):

1. Parar o serviço (`docker compose down` ou `sudo systemctl stop hoje`).
2. Copiar o backup para `data/db.db` (raiz do projeto no host).
3. Remover `data/db.db-wal` e `data/db.db-shm` antigos, se existirem.
4. Subir o serviço e testar `/api/health` + login de um cliente piloto.

## Rollback

Código: voltar ao commit anterior (`git checkout <sha>`) e reconstruir/reiniciar.
Dados: se a versão nova escreveu algo incompatível, restaurar o backup anterior
ao deploy. Por isso: **backup imediatamente antes de toda atualização**.

## Checklist de aceite do deploy

- [ ] `/api/health` responde `{"ok":true,...}`.
- [ ] Login demo e login de um cliente piloto funcionam.
- [ ] Criar pendência + salvar recibo (com/sem IA) pelo celular.
- [ ] `npm run backup` gera arquivo e a restauração foi simulada.
- [ ] HTTPS ativo, `.env` fora do Git, firewall só com portas necessárias.
