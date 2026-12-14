# QA Checklist
Automated: `npm test` runs 12 tests (baseline hand-calc, Optimized + Savings = Baseline, NaN/Infinity fuzzing, guardrails).

Manual (record on video):
- [ ] Baseline = $1,318.24 with defaults; sum of the line-item table matches.
- [ ] Toggle Savings Plan, CDN, cache, lifecycle: summary and chart update with no reload.
- [ ] Optimized + Savings = Baseline in every state (summary cards).
- [ ] Enter 0, -5, 10000000 in DAU and in each input: no NaN, the field is flagged and clamped on blur.
- [ ] Clear a field: treated as 0.
- [ ] Reset to baseline restores inputs, levers, and totals.
- [ ] Desktop 1920x1080 and DevTools mobile (iPhone 12, 390 px): no overlap or horizontal page scroll.
- [ ] Console has zero errors or warnings. Network shows 4 files and no 404.
- [ ] Guardrails: node count 1 or 2 with t3.medium (CPU warning), DB db.t3.large without cache (danger), Spot nodes 4 (capped).
