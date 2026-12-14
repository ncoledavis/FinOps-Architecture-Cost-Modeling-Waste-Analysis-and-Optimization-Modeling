# FinOps Cost Calculator
Static HTML/JS app (no build, no dependencies). Models an AWS multi-tier web app: baseline vs optimized monthly cost.

- Run: `npm start` then open http://localhost:8000 (or open `index.html`).
- Test: `npm test`
- Deploy: GitHub Pages (Settings > Pages > main branch, root).
- Model: `src/model.js` (pure functions). UI: `src/app.js`. Pricing audit: `PRICING_AUDIT.md`. QA: `QA_CHECKLIST.md`.

## Architecture
![Baseline architecture with monthly cost per component](docs/architecture.svg)

PNG copy for slides: `docs/architecture.png`.

## Formulas
- EC2 = (N - spot) x rate x 730 x (1 - SP) + spot x rate x 730 x (1 - spotDiscount) + EBS
- RDS = Multi-AZ rate x 730 x (1 - RI) + GB x 0.138 + max(0, IOPS - included) x 0.04
- NAT = gateways x 0.045 x 730 + remainingGB x 0.045, where remainingGB = NAT GB minus S3 share (gateway endpoint) minus other-AWS share (interface endpoints)
- Egress = tiered((direct GB - 100 free)) + CloudFront tiered((CDN GB - 1024 free)) + requests/10,000 x 0.01
- Inter-AZ = GB x (1 - cache hit rate) x 0.02
- S3 = tiered(hot GB) + cold GB x 0.0125 + retrieval GB x 0.01 + requests
- Savings = Baseline - Optimized (computed in cents); % = Savings / Baseline
