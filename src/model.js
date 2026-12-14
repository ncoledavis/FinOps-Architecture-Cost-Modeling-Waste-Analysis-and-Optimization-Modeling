/* FinOps cost model. Pure functions, no DOM. Works in browser (global FinOps) and Node (module.exports).
 * Prices: AWS us-east-1, On-Demand, USD. See PRICING_AUDIT.md for source/verification status of every rate. */
(function (root) {
  'use strict';

  var HOURS = 730; // AWS convention for a month
  var GB_PER_TB = 1024;

  var PRICING = {
    ec2: { // $/hr On-Demand, Linux, us-east-1
      't3.medium': { rate: 0.0416, vcpu: 2, ram: 4 },
      't3.large': { rate: 0.0832, vcpu: 2, ram: 8 },
      't3.xlarge': { rate: 0.1664, vcpu: 4, ram: 16 },
      't3.2xlarge': { rate: 0.3328, vcpu: 8, ram: 32 }
    },
    ebsGp3PerGbMonth: 0.08,
    ebsRootGb: 50,
    savingsPlanDiscount: 0.28, // EC2 1-yr, no upfront (assumption, verify)
    spotDiscount: 0.65, // typical t3 Spot discount (assumption, volatile)
    rds: { // Multi-AZ PostgreSQL $/hr (2x Single-AZ)
      'db.t3.large': { rate: 0.29, vcpu: 2, ram: 8 },
      'db.m5.large': { rate: 0.356, vcpu: 2, ram: 8 },
      'db.m5.xlarge': { rate: 0.712, vcpu: 4, ram: 16 },
      'db.m5.2xlarge': { rate: 1.424, vcpu: 8, ram: 32 }
    },
    rdsReservedDiscount: 0.31, // 1-yr no upfront Multi-AZ (assumption, verify)
    rdsGp3PerGbMonthMultiAz: 0.138,
    rdsIopsPerMonthMultiAz: 0.04, // above included baseline
    rdsIncludedIopsLarge: 12000, // storage >= 400 GB
    rdsIncludedIopsSmall: 3000,
    natPerHour: 0.045,
    natPerGb: 0.045,
    interfaceEndpointPerAzHour: 0.01,
    interfaceEndpointPerGb: 0.01,
    interAzPerGb: 0.02, // $0.01 out + $0.01 in
    egressFreeGb: 100,
    egressTiers: [[10240, 0.09], [40960, 0.085], [102400, 0.07], [Infinity, 0.05]],
    cloudFrontFreeGb: 1024,
    cloudFrontTiers: [[10240, 0.085], [40960, 0.08], [102400, 0.06], [Infinity, 0.04]],
    cloudFrontPer10kHttps: 0.01,
    s3StandardTiers: [[51200, 0.023], [460800, 0.022], [Infinity, 0.021]],
    s3IaPerGb: 0.0125,
    s3IaRetrievalPerGb: 0.01,
    s3PutPer1k: 0.005,
    s3GetPer1k: 0.0004,
    cacheNodePerHour: 0.065 // cache.t4g.medium
  };

  var AZS = 2;

  var INPUT_SPECS = [
    { id: 'dau', label: 'Daily active users', unit: 'users', def: 50000, min: 0, max: 1e9, group: 'Workload' },
    { id: 'requests', label: 'API requests / month', unit: 'requests', def: 15000000, min: 0, max: 1e12, group: 'Workload' },
    { id: 'egressGb', label: 'Internet egress', unit: 'GB/mo', def: 2048, min: 0, max: 1e8, group: 'Workload' },
    { id: 'natGb', label: 'NAT Gateway traffic', unit: 'GB/mo', def: 3072, min: 0, max: 1e8, group: 'Workload' },
    { id: 'natS3Pct', label: 'NAT traffic that goes to S3/DynamoDB', unit: '%', def: 55, min: 0, max: 100, group: 'Workload' },
    { id: 'natOtherAwsPct', label: 'NAT traffic that goes to other AWS services', unit: '%', def: 20, min: 0, max: 100, group: 'Workload' },
    { id: 'natGateways', label: 'NAT Gateways (baseline)', unit: 'count', def: 1, min: 0, max: 20, group: 'Workload' },
    { id: 'crossAzGb', label: 'Cross-AZ traffic (app to DB)', unit: 'GB/mo', def: 1000, min: 0, max: 1e8, group: 'Workload' },
    { id: 's3Tb', label: 'S3 storage', unit: 'TB', def: 5, min: 0, max: 1e6, group: 'Workload' },
    { id: 's3Puts', label: 'S3 PUT requests / month', unit: 'requests', def: 500000, min: 0, max: 1e12, group: 'Workload' },
    { id: 's3Gets', label: 'S3 GET requests / month', unit: 'requests', def: 2000000, min: 0, max: 1e12, group: 'Workload' },
    { id: 'dbStorageGb', label: 'DB storage (gp3)', unit: 'GB', def: 500, min: 0, max: 65536, group: 'Workload' },
    { id: 'dbIops', label: 'DB provisioned IOPS', unit: 'IOPS', def: 2000, min: 0, max: 64000, group: 'Workload' }
  ];

  var BASELINE_LEVERS = {
    computeType: 't3.xlarge', computeCount: 4, savingsPlan: false, spotNodes: 0,
    dbClass: 'db.m5.large', dbReserved: false,
    cache: false, cacheNodes: 2, cacheHitPct: 60,
    s3GatewayEndpoint: false,
    interfaceEndpoints: false, interfaceEndpointCount: 2,
    cdn: false, cdnSharePct: 80,
    lifecycle: false, coldPct: 70, coldRetrievalPct: 5
  };

  var RECOMMENDED_LEVERS = {
    computeType: 't3.large', computeCount: 4, savingsPlan: true, spotNodes: 0,
    dbClass: 'db.m5.large', dbReserved: true,
    cache: true, cacheNodes: 2, cacheHitPct: 60,
    s3GatewayEndpoint: true,
    interfaceEndpoints: false, interfaceEndpointCount: 2,
    cdn: true, cdnSharePct: 80,
    lifecycle: true, coldPct: 70, coldRetrievalPct: 5
  };

  var LEVER_LIMITS = {
    computeCount: [1, 200], spotNodes: [0, 200], cacheNodes: [2, 10], cacheHitPct: [0, 95],
    interfaceEndpointCount: [1, 20], cdnSharePct: [0, 100], coldPct: [0, 100], coldRetrievalPct: [0, 100]
  };

  var BASELINE_UTILIZATION = 0.18;

  function clampNum(v, min, max, fallback) {
    var n = typeof v === 'number' ? v : parseFloat(v);
    if (!isFinite(n)) n = fallback;
    if (n < min) n = min;
    if (n > max) n = max;
    return n;
  }

  function normalizeInputs(raw) {
    var out = {};
    INPUT_SPECS.forEach(function (s) {
      var v = raw && raw[s.id] !== undefined && raw[s.id] !== '' ? raw[s.id] : 0;
      out[s.id] = clampNum(v, s.min, s.max, 0);
    });
    if (out.natS3Pct + out.natOtherAwsPct > 100) out.natOtherAwsPct = 100 - out.natS3Pct;
    return out;
  }

  function normalizeLevers(raw) {
    var l = {};
    Object.keys(BASELINE_LEVERS).forEach(function (k) {
      var d = BASELINE_LEVERS[k];
      var v = raw && raw[k] !== undefined ? raw[k] : d;
      if (typeof d === 'boolean') l[k] = !!v;
      else if (typeof d === 'number') {
        var lim = LEVER_LIMITS[k];
        l[k] = clampNum(v, lim[0], lim[1], d);
        if (k !== 'cdnSharePct' && k !== 'coldPct' && k !== 'coldRetrievalPct' && k !== 'cacheHitPct') l[k] = Math.round(l[k]);
      } else l[k] = String(v);
    });
    if (!PRICING.ec2[l.computeType]) l.computeType = BASELINE_LEVERS.computeType;
    if (!PRICING.rds[l.dbClass]) l.dbClass = BASELINE_LEVERS.dbClass;
    return l;
  }

  function tiered(units, tiers) {
    var remaining = units, prev = 0, cost = 0;
    for (var i = 0; i < tiers.length && remaining > 0; i++) {
      var size = tiers[i][0] - prev;
      var take = Math.min(remaining, size);
      cost += take * tiers[i][1];
      remaining -= take;
      prev = tiers[i][0];
    }
    return cost;
  }

  function r2(x) { return Math.round(x * 100) / 100; }

  function line(lines, category, id, label, detail, cost) {
    lines.push({ category: category, id: id, label: label, detail: detail, cost: r2(cost) });
  }

  function fmtInt(n) { return Math.round(n).toLocaleString('en-US'); }

  function calc(rawInputs, rawLevers) {
    var i = normalizeInputs(rawInputs);
    var l = normalizeLevers(rawLevers);
    var P = PRICING;
    var lines = [];
    var warnings = [];

    // ---- Compute ----
    var ec2 = P.ec2[l.computeType];
    var maxSpot = Math.max(0, l.computeCount - 2); // keep >= 2 non-Spot nodes for AZ spread
    var spot = Math.min(l.spotNodes, maxSpot);
    if (l.spotNodes > spot) warnings.push({ level: 'warn', text: 'Spot nodes capped at ' + spot + ': at least 2 non-Spot nodes must remain so the app tier survives Spot interruptions.' });
    var steady = l.computeCount - spot;
    var spDisc = l.savingsPlan ? P.savingsPlanDiscount : 0;
    line(lines, 'Compute', 'ec2-steady', 'EC2 ' + l.computeType + (l.savingsPlan ? ' (1-yr Savings Plan)' : ' (On-Demand)'),
      steady + ' x $' + ec2.rate + '/hr x ' + HOURS + ' h' + (spDisc ? ' x (1 - ' + (spDisc * 100) + '%)' : ''),
      steady * ec2.rate * HOURS * (1 - spDisc));
    if (spot > 0) {
      line(lines, 'Compute', 'ec2-spot', 'EC2 ' + l.computeType + ' (Spot, stateless)',
        spot + ' x $' + ec2.rate + '/hr x ' + HOURS + ' h x (1 - ' + (P.spotDiscount * 100) + '%)',
        spot * ec2.rate * HOURS * (1 - P.spotDiscount));
    }
    line(lines, 'Compute', 'ebs-root', 'EBS gp3 root volumes', l.computeCount + ' x ' + P.ebsRootGb + ' GB x $' + P.ebsGp3PerGbMonth,
      l.computeCount * P.ebsRootGb * P.ebsGp3PerGbMonth);

    var baseVcpu = BASELINE_LEVERS.computeCount * P.ec2[BASELINE_LEVERS.computeType].vcpu;
    var newVcpu = l.computeCount * ec2.vcpu;
    var util = BASELINE_UTILIZATION * baseVcpu / newVcpu;
    if (util > 0.6) warnings.push({ level: 'danger', text: 'Projected CPU utilization is ' + Math.round(util * 100) + '% (baseline 18%). Above 60% leaves no headroom for spikes or an AZ failure, and t3 instances throttle or bill surplus credits. Add nodes or use a larger type.' });
    else if (util > 0.4) warnings.push({ level: 'warn', text: 'Projected CPU utilization is ' + Math.round(util * 100) + '%. Under N-1 (one node lost) it would exceed 60%.' });
    if (l.computeCount < 2) warnings.push({ level: 'danger', text: 'A single app node is a single point of failure. Keep at least 2 nodes across 2 AZs.' });

    // ---- Database (Multi-AZ is always on for production) ----
    var db = P.rds[l.dbClass];
    var dbDisc = l.dbReserved ? P.rdsReservedDiscount : 0;
    line(lines, 'Database', 'rds-instance', 'RDS PostgreSQL ' + l.dbClass + ' Multi-AZ' + (l.dbReserved ? ' (1-yr Reserved)' : ' (On-Demand)'),
      '$' + db.rate + '/hr x ' + HOURS + ' h' + (dbDisc ? ' x (1 - ' + (dbDisc * 100) + '%)' : ''),
      db.rate * HOURS * (1 - dbDisc));
    line(lines, 'Database', 'rds-storage', 'RDS gp3 storage (Multi-AZ)', fmtInt(i.dbStorageGb) + ' GB x $' + P.rdsGp3PerGbMonthMultiAz,
      i.dbStorageGb * P.rdsGp3PerGbMonthMultiAz);
    var included = i.dbStorageGb >= 400 ? P.rdsIncludedIopsLarge : P.rdsIncludedIopsSmall;
    var extraIops = Math.max(0, i.dbIops - included);
    line(lines, 'Database', 'rds-iops', 'RDS provisioned IOPS above included baseline',
      fmtInt(extraIops) + ' IOPS x $' + P.rdsIopsPerMonthMultiAz + ' (' + fmtInt(included) + ' included)', extraIops * P.rdsIopsPerMonthMultiAz);

    var baseDb = P.rds[BASELINE_LEVERS.dbClass];
    if (db.rate < baseDb.rate && !(l.cache && l.cacheHitPct >= 50)) {
      warnings.push({ level: 'danger', text: 'Database is smaller than baseline without a cache absorbing at least 50% of reads. Enable the cache first, or keep ' + BASELINE_LEVERS.dbClass + '.' });
    }

    // ---- Cache ----
    if (l.cache) {
      line(lines, 'Cache', 'redis', 'ElastiCache Redis cache.t4g.medium Multi-AZ', l.cacheNodes + ' nodes x $' + P.cacheNodePerHour + '/hr x ' + HOURS + ' h',
        l.cacheNodes * P.cacheNodePerHour * HOURS);
    }

    // ---- Networking ----
    var natS3 = i.natGb * i.natS3Pct / 100;
    var natOther = i.natGb * i.natOtherAwsPct / 100;
    var natRemaining = i.natGb;
    if (l.s3GatewayEndpoint) natRemaining -= natS3;
    var ifaceGb = 0;
    if (l.interfaceEndpoints) { ifaceGb = natOther; natRemaining -= ifaceGb; }
    natRemaining = Math.max(0, natRemaining);

    line(lines, 'Networking', 'nat-hourly', 'NAT Gateway hourly', i.natGateways + ' x $' + P.natPerHour + '/hr x ' + HOURS + ' h',
      i.natGateways * P.natPerHour * HOURS);
    line(lines, 'Networking', 'nat-data', 'NAT Gateway data processing', fmtInt(natRemaining) + ' GB x $' + P.natPerGb, natRemaining * P.natPerGb);

    if (l.s3GatewayEndpoint) {
      line(lines, 'Networking', 'vpce-gw', 'S3 Gateway VPC endpoint', 'No hourly or per-GB charge', 0);
    }
    if (l.interfaceEndpoints) {
      var epCost = l.interfaceEndpointCount * AZS * P.interfaceEndpointPerAzHour * HOURS;
      var epData = ifaceGb * P.interfaceEndpointPerGb;
      line(lines, 'Networking', 'vpce-if', 'Interface VPC endpoints',
        l.interfaceEndpointCount + ' endpoints x ' + AZS + ' AZ x $' + P.interfaceEndpointPerAzHour + '/hr x ' + HOURS + ' h + ' + fmtInt(ifaceGb) + ' GB x $' + P.interfaceEndpointPerGb,
        epCost + epData);
      var saved = ifaceGb * P.natPerGb - epData;
      if (saved < epCost) warnings.push({ level: 'warn', text: 'Interface endpoints cost more than they save at this traffic level (' + fmtInt(ifaceGb) + ' GB of NAT traffic moved). Break-even is roughly ' + fmtInt(epCost / (P.natPerGb - P.interfaceEndpointPerGb)) + ' GB/mo.' });
    }

    var cdnShare = l.cdn ? l.cdnSharePct / 100 : 0;
    var cdnGb = i.egressGb * cdnShare;
    var directGb = i.egressGb - cdnGb;
    line(lines, 'Networking', 'egress', 'Internet egress from EC2 (direct)',
      fmtInt(directGb) + ' GB, first ' + P.egressFreeGb + ' GB free, then tiered from $0.09',
      tiered(Math.max(0, directGb - P.egressFreeGb), P.egressTiers));
    if (l.cdn) {
      var cfReq = i.requests * cdnShare;
      line(lines, 'Networking', 'cloudfront', 'CloudFront data transfer + HTTPS requests',
        fmtInt(cdnGb) + ' GB (first ' + P.cloudFrontFreeGb + ' GB free) + ' + fmtInt(cfReq) + ' requests x $' + P.cloudFrontPer10kHttps + '/10k',
        tiered(Math.max(0, cdnGb - P.cloudFrontFreeGb), P.cloudFrontTiers) + cfReq / 10000 * P.cloudFrontPer10kHttps);
    }

    var crossGb = i.crossAzGb * (l.cache ? 1 - l.cacheHitPct / 100 : 1);
    line(lines, 'Networking', 'inter-az', 'Inter-AZ data transfer', fmtInt(crossGb) + ' GB x $' + P.interAzPerGb + ' ($0.01 each direction)', crossGb * P.interAzPerGb);

    // ---- Storage ----
    var s3Gb = i.s3Tb * GB_PER_TB;
    var coldGb = l.lifecycle ? s3Gb * l.coldPct / 100 : 0;
    var hotGb = s3Gb - coldGb;
    line(lines, 'Storage', 's3-standard', 'S3 Standard storage', fmtInt(hotGb) + ' GB, tiered from $0.023', tiered(hotGb, P.s3StandardTiers));
    if (l.lifecycle) {
      var retrGb = coldGb * l.coldRetrievalPct / 100;
      line(lines, 'Storage', 's3-ia', 'S3 Standard-IA storage + retrieval', fmtInt(coldGb) + ' GB x $' + P.s3IaPerGb + ' + ' + fmtInt(retrGb) + ' GB retrieved x $' + P.s3IaRetrievalPerGb,
        coldGb * P.s3IaPerGb + retrGb * P.s3IaRetrievalPerGb);
    }
    line(lines, 'Storage', 's3-put', 'S3 PUT/COPY/POST/LIST requests', fmtInt(i.s3Puts) + ' x $' + P.s3PutPer1k + '/1k', i.s3Puts / 1000 * P.s3PutPer1k);
    line(lines, 'Storage', 's3-get', 'S3 GET requests', fmtInt(i.s3Gets) + ' x $' + P.s3GetPer1k + '/1k', i.s3Gets / 1000 * P.s3GetPer1k);

    var byCategory = { Compute: 0, Database: 0, Cache: 0, Networking: 0, Storage: 0 };
    var cents = 0;
    lines.forEach(function (ln) { byCategory[ln.category] += Math.round(ln.cost * 100); cents += Math.round(ln.cost * 100); });
    Object.keys(byCategory).forEach(function (k) { byCategory[k] = byCategory[k] / 100; });
    var total = cents / 100;

    return {
      inputs: i, levers: l, lines: lines, byCategory: byCategory, total: total, warnings: warnings, utilization: util,
      unit: {
        per10kRequests: i.requests > 0 ? total / (i.requests / 10000) : null,
        perDau: i.dau > 0 ? total / i.dau : null
      }
    };
  }

  function compare(rawInputs, rawLevers) {
    var base = calc(rawInputs, BASELINE_LEVERS);
    var opt = calc(rawInputs, rawLevers);
    var savingsCents = Math.round(base.total * 100) - Math.round(opt.total * 100);
    var savings = savingsCents / 100;
    return {
      baseline: base, optimized: opt, savings: savings,
      pctSaved: base.total > 0 ? savings / base.total * 100 : 0
    };
  }

  var api = {
    HOURS: HOURS, PRICING: PRICING, INPUT_SPECS: INPUT_SPECS, BASELINE_LEVERS: BASELINE_LEVERS, RECOMMENDED_LEVERS: RECOMMENDED_LEVERS,
    calc: calc, compare: compare, normalizeInputs: normalizeInputs, normalizeLevers: normalizeLevers, tiered: tiered, defaultInputs: function () {
      var o = {}; INPUT_SPECS.forEach(function (s) { o[s.id] = s.def; }); return o;
    }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FinOps = api;
})(typeof window !== 'undefined' ? window : this);
