# Pricing Audit (AWS us-east-1, On-Demand)

Status column: **Verify** = entered from memory of AWS list prices and not yet checked against the AWS Pricing Calculator. Check each one at https://calculator.aws and change the value in `src/model.js` (`PRICING`) if it differs. Record the result in the last column.

| Item | Rate used | Where | Status | Calculator result |
|---|---|---|---|---|
| EC2 t3.medium / large / xlarge / 2xlarge | $0.0416 / 0.0832 / 0.1664 / 0.3328 per hr | `ec2` | Verify | |
| EBS gp3 | $0.08 per GB-mo | `ebsGp3PerGbMonth` | Verify | |
| EC2 1-yr Savings Plan discount | 28% | `savingsPlanDiscount` | Assumption. Look up the exact t3 rate. | |
| Spot discount | 65% | `spotDiscount` | Assumption. Varies by AZ and time. | |
| RDS PostgreSQL Multi-AZ db.t3.large / m5.large / m5.xlarge / m5.2xlarge | $0.29 / 0.356 / 0.712 / 1.424 per hr | `rds` | Verify | |
| RDS 1-yr RI discount | 31% | `rdsReservedDiscount` | Assumption | |
| RDS gp3 Multi-AZ storage | $0.138 per GB-mo | `rdsGp3PerGbMonthMultiAz` | Verify | |
| RDS gp3 extra IOPS Multi-AZ | $0.04 per IOPS-mo; 12,000 included at 400 GB+ | `rdsIops*` | Verify | |
| NAT Gateway | $0.045/hr + $0.045/GB | `natPerHour`, `natPerGb` | Matches the checklist figure | |
| Interface endpoint | $0.01/hr per AZ + $0.01/GB | `interfaceEndpoint*` | Verify | |
| Inter-AZ transfer | $0.01/GB each direction ($0.02 total) | `interAzPerGb` | Verify | |
| Internet egress | 100 GB free, then $0.09 / 0.085 / 0.07 / 0.05 per GB | `egressTiers` | Verify tier edges | |
| CloudFront | 1 TB free, $0.085 first 10 TB, $0.01 per 10k HTTPS | `cloudFront*` | Verify tier edges | |
| S3 Standard | $0.023 / 0.022 / 0.021 per GB tiers | `s3StandardTiers` | Verify | |
| S3 Standard-IA | $0.0125 per GB, $0.01 per GB retrieval | `s3Ia*` | Verify | |
| S3 PUT / GET | $0.005 / $0.0004 per 1,000 | `s3PutPer1k`, `s3GetPer1k` | Verify | |
| ElastiCache cache.t4g.medium | $0.065 per hr | `cacheNodePerHour` | Verify | |

## Modeling decisions that correct common AI mistakes
- **NAT data processing** ($0.045/GB) is a separate line from the NAT hourly fee and from internet egress.
- **Inter-AZ traffic** is its own line at $0.02/GB round trip.
- **Provisioned IOPS:** a 500 GB gp3 RDS volume includes 12,000 IOPS, so the prompt's 2,000 IOPS costs $0 extra. A naive model charges for it.
- **Multi-AZ is locked on.** Production DB failover is never optimized away.
- **Spot** applies only to the stateless app tier, and at least 2 nodes always stay On-Demand/Savings Plan.
- **Discounts do not stack on the same node:** Savings Plan applies to non-Spot nodes only; Spot nodes use the Spot discount only.
- **Interface endpoints** can cost more than they save. The app warns and shows break-even.
- **Right-sizing** is blocked by a warning when projected CPU exceeds 60% (baseline 18% of 16 vCPU).

## Not modeled
ALB, CloudWatch, backups beyond free allocation, S3 lifecycle transition request fees (one-time), data egress from NAT to the internet counted again, support plan, taxes.

## Discrepancy log
Fill in as you audit (example: "AI draft used $0.09/GB for NAT processing; corrected to $0.045").

| Item | AI draft value | Correct value | Source |
|---|---|---|---|
| | | | |
