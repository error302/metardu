# METARDU → Azure migration runbook

Status: **executed on 2026-12-18**. The Azure VM is production; the laptop stack is local/rollback-only pending cleanup.

## Target architecture (chosen: one VM)

| Piece | Local today | On Azure |
|---|---|---|
| App, worker, collaboration, NTRIP, backup, Redis, Postgres | 7 Docker containers on the laptop | the same 7 containers, same `docker-compose.yml`, on one Linux VM |
| Database | `postgis/postgis:15-3.3` container, 30 MB, 135 migrations | same image, restored from the verified dump |
| Public entry | `cloudflared` Windows service → `127.0.0.1:3000` | `cloudflared` systemd service on the VM → `127.0.0.1:3000` |
| DNS | Cloudflare, tunnel CNAME | **unchanged** — the same tunnel, a different connector |
| TLS | Cloudflare edge | unchanged (Cloudflare edge) |

Chosen over Container Apps + Azure Database because: managed Postgres alone is
~$13/mo, Redis is ~$16/mo, and six rewired services is more failure surface for
a single-tenant workspace. One VM keeps the proven compose stack byte-identical.

## Cost (student credit = $100)

| Item | Est. monthly |
|---|---|
| `Standard_B2s` (2 vCPU, 4 GiB) | $30–38 depending on region |
| 64 GiB Standard SSD OS disk | ~$4.80 |
| Static public IP | ~$2.90 |
| Egress (light) | ~$0–2 |
| **Total** | **~$38–46** |

That is **~2.5 months**, not 12. Levers: `Standard_B1ms` (1 vCPU, 2 GiB) is
~half the price and enough for the measured ~600 MB working set, at the cost of
headroom during `next build` (we ship prebuilt images, so builds are not run
there). Resize is a reboot, reversible.

The credit is for individual/learning use; `metardu.space` serving paying
clients is commercial. After the credit, this is a real ~$30–45/mo bill.

## Data safety

Artifacts in `.cache/azure-migration/` (never committed):

| File | sha256 |
|---|---|
| `db_20261218_0736.sql.gz` | `e0256f7b…674bd006` |
| `roles_20261218_0736.sql` | `b13595eb…3e6ec4b` |
| `uploads_20261218_0736.tar.gz` | `874f2135…df662b8d` |

Restore rehearsal **passed** on 2026-12-18: a throwaway Postgres 15 + PostGIS
restored the dump and matched production exactly — 170 tables, 5 views, 224 RLS
policies, ledger 135 (`130_sync_receipts`), identical extension and role sets,
and identical row counts for every table (digest `8D64DFDF…`).

## Steps

### 1. Create the VM (owner: `az login` first)

```bash
az login
az account show --query "{name:name,id:id,state:state}" -o table

az group create -n metardu-rg -l southafricanorth

az vm create -n metardu-vm -g metardu-rg \
  --image Ubuntu2404 --size Standard_B2s \
  --admin-username metardu \
  --ssh-key-values ~/.ssh/id_ed25519.pub \
  --public-ip-sku Standard --os-disk-size-gb 64 --storage-sku StandardSSD_LRS
```

Then restrict SSH to the owner's address only and remove the default
internet-wide rule:

```bash
MYIP=$(curl -s https://api.ipify.org)
az network nsg rule create -g metardu-rg --nsg-name metardu-vmNSG \
  -n allow-ssh-owner --priority 100 --access Allow --protocol Tcp \
  --direction Inbound --source-address-prefixes "$MYIP/32" --destination-port-ranges 22
az network nsg rule delete -g metardu-rg --nsg-name metardu-vmNSG -n default-allow-ssh
```

### 2. Transfer the exact running state

Images are shipped, not rebuilt: `NEXT_PUBLIC_*` values are baked at build
time, so a rebuild on the VM could silently change the public URLs.

```bash
docker save metardu-metardu-app:latest metardu-metardu-worker:latest \
  metardu-metardu-collaboration:latest metardu-metardu-ntrip:latest \
  metardu-metardu-backup:latest | gzip -1 > .cache/azure-migration/images.tar.gz

scp .cache/azure-migration/{images.tar.gz,db_*.sql.gz,roles_*.sql,uploads_*.tar.gz} \
  metardu@<vm-ip>:/tmp/
scp docker-compose.yml Dockerfile Dockerfile.collaboration Dockerfile.ntrip Dockerfile.backup \
  scripts/azure/vm-bootstrap.sh metardu@<vm-ip>:/tmp/
scp .env metardu@<vm-ip>:/tmp/metardu.env      # secrets: scp only, never git
scp .env.tunnel-token metardu@<vm-ip>:/tmp/tunnel-token   # cloudflare tunnel token: scp only, never git
```

### 3. Bootstrap and restore

```bash
ssh metardu@<vm-ip>
sudo mkdir -p /opt/metardu/release
sudo mv /tmp/{images.tar.gz,db_*.sql.gz,roles_*.sql,uploads_*.tar.gz,docker-compose.yml,Dockerfile*} /opt/metardu/release/
sudo mv /tmp/metardu.env /opt/metardu/release/.env
sudo bash /tmp/vm-bootstrap.sh
```

The script is idempotent, refuses to overwrite an existing database, and prints
the restored ledger row count.

### 4. Verify before any traffic moves

```bash
cd /opt/metardu && docker compose --env-file .env ps
docker exec metardu-postgres psql -U metardu -d metardu -At -c \
  "SELECT count(*), max(version) FROM schema_migrations;"
curl -s -o /dev/null -w '%{http_code}\n' -H 'Host: metardu.space' http://127.0.0.1:3000/api/public/health
```

Expect 7 healthy containers, `135|130_sync_receipts`, and `200`.

### 5. Cutover (no DNS change)

The Cloudflare tunnel routes by connector, so the hostname never changes. The
live connector is a **remotely-managed token tunnel** (token in
`.env.tunnel-token`, not in git), not the older locally-managed
`~/.cloudflared/config.yml` + credentials pair — that pair is stale and fails
with `Invalid tunnel secret`.

```bash
# on the VM
curl -fsSL -o /tmp/cloudflared.deb \
  https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64.deb
sudo dpkg -i /tmp/cloudflared.deb
sudo install -m 600 -o root -g root /tmp/tunnel-token /etc/cloudflared/tunnel-token
sudo tee /etc/systemd/system/cloudflared.service >/dev/null <<'EOF'
[Unit]
Description=Cloudflare Tunnel (metardu)
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
ExecStart=/usr/local/bin/cloudflared tunnel --no-autoupdate --protocol http2 run --token-file /etc/cloudflared/tunnel-token
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF
sudo systemctl daemon-reload && sudo systemctl enable cloudflared
```

Then, in this order:

1. Stop the laptop connector: `Stop-Service cloudflared` (elevated) and kill any
   standalone `cloudflared.exe tunnel ... --token-file` process (runs as `user`).
2. `sudo systemctl start cloudflared` on the VM; wait for
   `Registered tunnel connection` in `journalctl -u cloudflared`.
3. Confirm `https://metardu.space/api/public/health` = 200 and that the JSON
   `uptime` matches the VM app (not the laptop's).
4. Disable the laptop `METARDU-Startup` scheduled task so a logon/reboot cannot
   relaunch the old connector against the stale laptop database.
5. Sign in, open a project, open collaboration, upload a file, run a sync.
6. Keep the laptop stack and volumes intact until the owner confirms. Once
   Azure accepts writes, a return to the laptop requires data reconciliation.

### 6. Rollback

1. Stop new writes and take a verified backup of the Azure database and uploads.
   Preserve the VM and its volumes.
2. If Azure has accepted writes since the migration snapshot, restore or
   reconcile those changes into the laptop stack and verify data before
   sending traffic there. Do not serve the stale laptop database as current.
3. Stop `cloudflared` on the VM so the two connectors cannot serve different
   databases at once.
4. Start the laptop connector only after the laptop data is current. Confirm
   the public health endpoint, sign-in, project data and uploads again.
5. Leave the VM intact until the return is accepted.

The laptop's Docker volumes were untouched by migration, preserving the source
snapshot. A later rollback **does** depend on Azure's newer data if users have
written to the Azure site.

## Cutover receipt — 2026-12-18

- VM: `metardu-vm`, `Standard_B2als_v2` (2 vCPU / 4 GiB), `southafricanorth`,
  Ubuntu 24.04, 64 GB StandardSSD (E6), static IPv4 `20.164.40.153`,
  resource group `metardu-rg`, NSG `metardu-vmNSG` (rule `allow-ssh-owner`
  restricted to the owner's current /32; update it when the ISP rotates the IP).
- 2 GB swap added (`/swapfile`, `vm.swappiness=10`).
- Images shipped as `docker save`, not rebuilt: 5 `metardu-*` images loaded,
  release/build `6a3c6d0517e42f943ca7ec11247bfc0b2f37496d`, version `1.0.1`.
- Data: `db_20261218_0736.sql.gz` (sha256 `e0256f7b...`) restored into the
  stack's `metardu-postgres`; row-count digest
  `8D64DFDFCFF49F5C0E6C70A6B10FE4868308AB884DC8702AFC8A2387D2737316` matches
  the rehearsal and live. Live dump hash `e3bfb4bb...` was identical at cutover
  (no writes between snapshot and switch). Ledger `135:130_sync_receipts`,
  170 public tables, `sync_receipts` present.
- Bootstrap fixes learned live: compose service keys are `metardu-postgres` /
  `metardu-redis` (not `postgres`/`redis`); restore resets `metardu` to an
  empty database first because the fresh PostGIS volume pre-creates extensions
  and collides on restore.
- Connector: `cloudflared 2026.12.2` on the VM, systemd `cloudflared` service
  active+enabled, token-file auth (`/etc/cloudflared/tunnel-token`, mode 600),
  `--protocol http2`, 4 registered connections (jnb01/04/06); remote ingress
  `metardu.space` and `www.metardu.space` -> `http://127.0.0.1:3000`.
- Laptop after cutover: `Cloudflared` Windows service stopped, StartType Manual;
  standalone token connector killed; `METARDU-Startup` scheduled task Disabled;
  laptop Docker stack left running (rollback path).
- Public verification at cutover: `https://metardu.space/` 200,
  `/api/public/health` 200 with `uptime` matching the VM app, `www` 200.
- Not yet done / owner follow-ups: confirm in-app sign-in, project open,
  collaboration, upload and sync from the VM; then optionally stop the laptop
  stack and remove the staged `/opt/metardu/release` payload (dump, `.env`
  copy, `images.tar.gz`); move secrets to Key Vault; recharge/pay-as-you-go
  after the student credit (~2.2 months at ~$46/mo).

### CI/CD public-health verification — 2026-12-18

- `.github/workflows/deploy.yml` builds immutable GHCR images on GitHub-hosted
  runners and deploys them on the VM's self-hosted runner. The deployed
  containers report release `02c57820a86cae5fd1441074c231909fe7c575df`.
- Cloudflare Bot Fight Mode challenged the VM's own automated requests to the
  public health endpoint (`cf-mitigated: challenge`) even though the containers
  were healthy. A zone-scoped IP Access **allow** rule now covers only the
  owned static VM IPv4 `20.164.40.153` (rule
  `8486d5999638432c804bdd5ca8f4b380`). Bot Fight Mode remains enabled for all
  other traffic; DNS, HTTPS and tunnel configuration were not changed.
- After that exception, the VM received HTTP 200 for both
  `https://metardu.space/api/public/health` and `https://metardu.space/`.
  Review/remove the exception if the VM's static IP changes; do not replace it
  with a blanket Bot Fight Mode disable.

## Secrets

`.env` (50+ keys: DB, auth, PayPal, M-Pesa, Resend, Google OAuth, VAPID,
NVIDIA) moves by `scp` into `/opt/metardu/.env`, mode 600, root-owned
directory. Never committed, never baked into an image. Hardening step once live:
move it to Azure Key Vault and reference it at boot.

## Owner actions

- `az login` (only you can authenticate).
- Confirm the region and the recurring cost after the credit.
- Stop/start the `cloudflared` Windows service at cutover (needs elevation);
  started at logon by the `METARDU-Startup` scheduled task (now Disabled).
- Play Console: the Android build points at `https://metardu.space`, so the
  hosting move is invisible to it — but do not cut over during a Play review
  window.

## Current verification — 2026-12-19

The migration above was already executed before this check. Read-only checks
confirmed that `metardu-vm` is running in `southafricanorth` on
`Standard_B2als_v2`, with static public IP `20.164.40.153`. The VM's
`cloudflared` service is active and enabled. Its seven required containers are
running; app, collaboration, worker, NTRIP, Redis and Postgres report healthy.
The database migration ledger remains `135|130_sync_receipts`. The VM has 48 GB
free on `/`, and the `postgres_data`, `uploads_data`, `redis_data` and `backups`
volumes exist. The VM's application `.env` and tunnel token both have mode 600.
The backup volume contains a database dump and uploads archive dated
2026-12-19 02:00 UTC; their contents were **not** restored in this check.

The public and VM loopback `/api/public/health` endpoints returned the same
release `18f275a956f35bdaebcb4a7094c09159b50215fb` with database, Redis and
disk checks healthy. The latest production GitHub Actions deployment for that
commit passed. `https://metardu.space/` and `https://www.metardu.space/`
returned 200. Public `wss://metardu.space/ws/collaboration` upgraded, then
the room server rejected an unauthorized test with close code 1008; the
unauthenticated ticket request returned 401. This proves public WSS routing
and access rejection, not an authenticated collaboration session.

Cloudflare nameservers currently serve the domain. The tunnel hostname and
Cloudflare edge TLS mean no registrar record change was required. The app image
was built with `NEXT_PUBLIC_WS_URL=wss://metardu.space/ws/collaboration` and
`NEXT_PUBLIC_COLLABORATION_SAME_ORIGIN=1` in the production workflow. Port
3001 stays private to the Docker network.

On the laptop, `cloudflared` and Docker Desktop services are stopped and the
`METARDU-Startup` task is disabled. `npm run docker:verify` could not inspect
the local containers because the Docker engine is unavailable. The local stack
and volumes were not deleted or modified during this check.

The ~$38–46/month figure above is a planning estimate, not measured Azure
spend or a verified price for the current `Standard_B2als_v2` SKU. At that
rate, $100 lasts about 2.2–2.6 months, short of a full three months. No Azure
budget is configured for `metardu-rg`. Moe should inspect the Azure Cost
Management forecast and remaining student credit, then set a budget alert.
Microsoft's Azure for Students FAQ limits use to education, noncommercial
research, or developing, testing and demonstrating applications for those
purposes; Moe needs to confirm the subscription is suitable for METARDU's
actual production use before relying on the credit.

Owner acceptance still needed: sign in with a real account, open an existing
project, test a permitted collaboration session with two clients, upload and
retrieve a file, and verify sync. Do not decommission the laptop data until
these checks pass and a current backup has been restored successfully. Daily
backups currently share the VM disk; arrange an off-VM copy for protection
against VM or disk loss. If Moe is not already signed in to Azure, only he can
complete `az login`; if DNS or the Cloudflare zone later needs changing, only
the owner should approve that change.
