# METARDU → Azure migration runbook

Status: **prepared, not executed**. The laptop remains production until cutover.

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
scp "$USERPROFILE/.cloudflared/config.yml" "$USERPROFILE/.cloudflared/388a6a1a-736d-47f8-825b-f7db964d4cdf.json" \
  metardu@<vm-ip>:/tmp/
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

The Cloudflare tunnel routes by connector, so the hostname never changes:

```bash
# on the VM
sudo mkdir -p /etc/cloudflared && sudo cp /tmp/config.yml /etc/cloudflared/
sudo cp /tmp/388a6a1a-*.json /etc/cloudflared/ && sudo chmod 600 /etc/cloudflared/*.json
curl -fsSL https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64 \
  -o /usr/local/bin/cloudflared && sudo chmod +x /usr/local/bin/cloudflared
sudo cloudflared service install
```

Then, in this order:

1. Stop the laptop connector: `Stop-Service cloudflared` (elevated).
2. Wait ~10 s, then from an external network confirm `https://metardu.space/api/public/health` = 200.
3. Sign in, open a project, open collaboration, upload a file, run a sync.
4. Only then leave the laptop service stopped.

### 6. Rollback (under two minutes)

1. `Start-Service cloudflared` on the laptop (elevated).
2. Confirm the public health endpoint and sign-in again.
3. Leave the VM running; nothing on it was destructive.

The laptop's Docker volumes are untouched by every step above, so rollback never
depends on the Azure copy.

## Secrets

`.env` (50+ keys: DB, auth, PayPal, M-Pesa, Resend, Google OAuth, VAPID,
NVIDIA) moves by `scp` into `/opt/metardu/.env`, mode 600, root-owned
directory. Never committed, never baked into an image. Hardening step once live:
move it to Azure Key Vault and reference it at boot.

## Owner actions

- `az login` (only you can authenticate).
- Confirm the region and the recurring cost after the credit.
- Stop/start the `cloudflared` Windows service at cutover (needs elevation).
- Play Console: the Android build points at `https://metardu.space`, so the
  hosting move is invisible to it — but do not cut over during a Play review
  window.
