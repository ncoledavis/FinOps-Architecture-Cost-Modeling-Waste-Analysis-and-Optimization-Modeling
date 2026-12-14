# Video Script (6:30)

**Before recording**
- Open 4 tabs: (1) `docs/architecture.svg`, (2) AWS Pricing Calculator with NAT Gateway open, (3) the live app, (4) `PROMPT_LOG.md` or your AI chat.
- Chrome, window 1920x1080, DevTools closed. Reload the app once so it is at defaults.
- Do a dry run. All numbers below come from the app at default inputs.
- Replace the "Your audit finding" box in Part 1 with what you actually found in the AI's draft and AWS's calculator. Do not say a price was wrong unless you checked it.

Legend: **DO** = on-screen action. **SAY** = spoken line (adapt to your own words).

---

## Part 1. Architecture and AI audit (0:00 to 1:30)

**Diagram (tab 1)**

Open `docs/architecture.svg` in a browser tab (or `docs/architecture.png`). It is also embedded in the README.

**DO** Show the diagram. 
**SAY** "This is a typical three-tier web app on AWS us-east-1: four always-on t3.xlarge servers at 18% CPU, a Multi-AZ PostgreSQL database, a NAT Gateway carrying 3 TB a month, 2 TB of internet egress, and 5 TB in S3 Standard. There is no cache and no CDN."

**DO** Switch to the AI chat or `PROMPT_LOG.md`. Scroll to the AI's first cost table.
**SAY** "I asked an AI to build the cost breakdown and the dashboard. Then I audited it against the AWS Pricing Calculator, because LLMs get prices wrong and skip hidden fees."

**DO** Switch to the AWS Pricing Calculator tab (NAT Gateway). Point at $0.045 per hour and $0.045 per GB.
**SAY** "Your audit finding goes here. Example: the AI drafted [X]. AWS lists $0.045 per GB for NAT processing, so I corrected it. On 3 TB that is $138.24 a month, more than the NAT's own hourly fee of $32.85."

**DO** Switch to the app, scroll to the line-item table. Point at the NAT data, inter-AZ, and RDS IOPS rows.
**SAY** "Three things the model handles on purpose. NAT data processing and inter-AZ transfer are their own line items. And the 2,000 provisioned IOPS cost nothing extra, because a 500 GB gp3 volume includes 12,000. And I rejected unsafe cuts: Multi-AZ on the database is locked on, and Spot is only allowed for stateless app nodes."

---

## Part 2. Live calculator (1:30 to 3:30)

**DO** Switch to the app, scroll to top. Point at the cards.
**SAY** "Baseline is $1,318.24 a month. Compute $501.89, database $328.88, networking $366.41, storage $121.06. Cost per 10,000 API requests is 88 cents, and per daily user is 2.6 cents."

Now toggle each lever. After each, point at the summary cards and the chart. Press **Reset to baseline** between steps so each number is a single lever. (Savings below are versus the $1,318.24 baseline.)

| # | DO | SAY (key point) | Result |
|---|---|---|---|
| 1 | Instance type to `t3.large` | "Right-sizing. 18% CPU on 16 vCPUs means we can halve the vCPUs and stay near 36%." | Saves $242.95 (18.4%) |
| 2 | Add checkbox: 1-year Savings Plan | "Commitment discount stacks on the smaller size." | With #1: saves $310.97 (23.6%). Cost per 10k requests falls to $0.67 |
| 3 | Reset. Check 1-year Reserved Instance (database) | "Same idea for RDS. Only the instance gets the discount, not storage." | Saves $80.56 (6.1%) |
| 4 | Reset. Check S3 Gateway VPC endpoint | "This is free. It removes the S3 share of NAT traffic, 55% in my profile." | Saves $76.03 (5.8%) |
| 5 | Reset. Check CloudFront, leave at 80% | "CloudFront gives 1 TB free and a lower per-GB rate than EC2 egress." | Saves $83.24 (6.3%) |
| 6 | Reset. Check S3 lifecycle | "70% of data not touched in 30 days moves to Standard-IA." | Saves $35.84 (2.7%) |
| 7 | Reset. Check Redis cache | "Honest result: on its own the cache adds cost, +$82.90. It pays off only if it lets you downsize the database or protects latency." | Savings goes negative and the cards turn red |
| 8 | Check Interface VPC endpoints | "Another honest one: at this traffic level they cost more than they save, and the app warns me." | Warning shown, about -$7.69 |
| 9 | Click **Apply recommended** | "All four main levers together." | $814.50, saves $503.74 (38.2%). $0.54 per 10k requests, 1.6 cents per user |

**DO** Point at the chart. 
**SAY** "The bar shows which categories shrank. Optimized plus savings always equals baseline."

---

## Part 3. QA and DevTools (3:30 to 5:15)

**DO** Click **Reset to baseline**. 
**SAY** "First check: reset restores everything. Baseline is $1,318.24 again."

**Edge cases (DO each, SAY one short line)**
1. Click the Daily active users field, type `0`, then Tab. SAY "Zero users: cost per user shows n/a, not NaN."
2. Same field, type `-5`, then Tab. SAY "Negative numbers are flagged and clamped to 0." Point at the orange field and the warning text.
3. Same field, type `10000000`, then Tab. SAY "Ten million users: no broken layout."
4. In Internet egress, type `99999999`, then Tab. SAY "Maximum egress still gives a finite number."
5. Delete the contents of API requests (empty). SAY "Empty is treated as zero."
6. Click **Reset to baseline**.

**Guardrails (DO each)**
7. Set node count to 2 and instance type to `t3.medium`. SAY "The app shows an availability warning: projected CPU is too high, even though this looks like the cheapest option."
8. Reset. Set database to `db.t3.large` with the cache off. SAY "Smaller database with no cache gets a danger warning."
9. Reset. Set node count to 4 and drag Spot nodes to 4. SAY "Spot is capped so two non-Spot nodes always remain."

**Responsive view (DO)**
10. Press F12 (or Cmd+Option+I). Click the device toolbar icon (Cmd+Shift+M). Choose iPhone 12 Pro (390 wide). Scroll slowly from top to bottom. SAY "No overlap, no horizontal page scroll. Wide tables scroll inside their own box."
11. Switch the device toolbar to Responsive, type width 1920, height 1080.

**Console and network (DO)**
12. Click the **Console** tab. Press the clear icon, then press Cmd+R to reload. SAY "Zero errors, zero warnings."
13. Click the **Network** tab, reload. SAY "Four files load: HTML, CSS and two scripts. No 404s, and it loads in milliseconds because it is all client-side."
14. Optional: in a terminal, run `npm test`. SAY "12 automated tests also pass, including one that proves optimized plus savings equals baseline."

---

## Part 4. Conclusion (5:15 to 6:30)

**DO** Return to the app with **Apply recommended** on, or show the chart.
**SAY** (adapt)
"Cost is one of several constraints, not the only goal. The biggest saving in this model, going to two `t3.medium` nodes, would have saved 33%, but it pushes CPU past 60% and removes the headroom to survive losing an AZ. So I blocked it with a warning instead of recommending it.

The safe savings came from removing waste that does not touch the user: right-sizing with headroom, commitments on steady load, free VPC endpoints, and tiering cold data. I kept Multi-AZ on the database because failover is a non-negotiable SLA, and I limited Spot to stateless work.

The cache shows the other side: it costs money, and it only makes sense if latency or database load requires it. A good architect prices every change in dollars and in risk, and ships only the changes that pass both. Thank you."

---

## Submission checklist
- [ ] Live URL (GitHub Pages)
- [ ] GitHub repository link
- [ ] `PROMPT_LOG.md` filled in
- [ ] `PRICING_AUDIT.md` verification column and discrepancy table filled in
- [ ] Video under 6:30
