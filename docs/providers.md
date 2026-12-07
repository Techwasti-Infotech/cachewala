# Provider Setup Guides

## 1. Local or Docker Redis / Valkey / DragonflyDB

1. Start your local server (for example with Docker):
   ```bash
   docker run -d --name redis-dev -p 6379:6379 redis:7-alpine
   # or Valkey:
   docker run -d --name valkey-dev -p 6379:6379 valkey/valkey:8-alpine
   # or Dragonfly:
   docker run -d --name dragonfly-dev -p 6379:6379 docker.dragonflydb.io/dragonflydb/dragonfly
   ```
2. Start the CacheWala Bridge:
   ```bash
   npm run bridge
   ```
3. In CacheWala, click **+ New**, pick **Redis** (or **Valkey** / **DragonflyDB**), keep `127.0.0.1:6379`, and paste the Bridge Auth Token into **Bridge & Providers**.

---

## 2. AWS ElastiCache (Redis OSS / Valkey / Memcached)

AWS ElastiCache clusters usually live inside a private VPC subnet. Open a port-forward tunnel first, then connect CacheWala to `127.0.0.1`.

### Option A: SSH Bastion Tunnel
```bash
ssh -N -L 6379:<YOUR_ELASTICACHE_ENDPOINT>:6379 ec2-user@<BASTION_PUBLIC_IP>
```

### Option B: AWS Systems Manager (SSM) Session Manager (No SSH key needed)
```bash
aws ssm start-session \
  --target <BASTION_INSTANCE_ID> \
  --document-name AWS-StartPortForwardingSessionToRemoteHost \
  --parameters host="<YOUR_ELASTICACHE_ENDPOINT>",portNumber="6379",localPortNumber="6379"
```

### In CacheWala UI
- **Provider**: `AWS ElastiCache`
- **Host**: `127.0.0.1`
- **Port**: `6379`
- **Use TLS**: Check **Use TLS** if in-transit encryption is enabled on your ElastiCache replication group.
- **Read-Only Safe Mode**: Recommended (`checked`) for staging/production clusters.

---

## 3. Upstash Redis / Vercel KV (Direct HTTPS — No Bridge)

1. Copy your **UPSTASH_REDIS_REST_URL** (or `KV_REST_API_URL`) and **UPSTASH_REDIS_REST_TOKEN** (or `KV_REST_API_TOKEN`).
2. In CacheWala, click **+ New** → **Upstash Redis / Vercel KV**.
3. Paste the URL and Token and click **Add Connection**. No local bridge is required.

---

## 4. Cloudflare Workers KV (Direct HTTPS — No Bridge)

1. In the Cloudflare Dashboard, create an API Token with **Workers KV Storage: Edit** (or **Read**) permission.
2. Note your **Account ID** and **KV Namespace ID**.
3. In CacheWala, click **+ New** → **Cloudflare Workers KV** and enter those three values.

---

## 5. Memcached

1. Start Memcached locally or port-forward it:
   ```bash
   docker run -d --name memcached-dev -p 11211:11211 memcached:1.6-alpine
   ```
2. Start CacheWala Bridge (`npm run bridge`).
3. Add a **Memcached** connection on `127.0.0.1:11211`.
4. CacheWala inspects Memcached keys via `stats items` + `stats cachedump` and reads/writes values via ASCII protocol.

---

## 6. GCP Memorystore & Azure Cache for Redis

- **GCP Memorystore**: Open an IAP tunnel through a Compute Engine bastion:
  ```bash
  gcloud compute ssh <BASTION_VM> --tunnel-through-iap -- -N -L 6379:<MEMORYSTORE_IP>:6379
  ```
  Then connect CacheWala to `127.0.0.1:6379`.
- **Azure Cache for Redis**: Defaults to port `6380` with **Use TLS** enabled and your Azure Access Key as the password.
