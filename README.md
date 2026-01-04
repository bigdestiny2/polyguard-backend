# PolyGuard Backend

24/7 Polymarket monitoring backend.

## Deploy to Railway

1. Push to GitHub
2. railway.app → New Project → Deploy from GitHub
3. Add variables: `PORT=3001`, `PROXY_URL=https://misty-hill-08bsda.bigdestiny-bd.workers.dev`
4. Generate domain

## Endpoints

- `GET /health` - Status
- `GET /api/transactions` - Recent trades
- `GET /api/anomalies` - Detected anomalies
- `GET /api/stats` - Statistics
