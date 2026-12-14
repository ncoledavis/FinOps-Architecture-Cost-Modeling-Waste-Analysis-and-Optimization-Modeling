const test = require('node:test');
const assert = require('node:assert/strict');
const F = require('../src/model.js');
const D = F.defaultInputs();

test('baseline total matches hand calculation', () => {
  const b = F.calc(D, F.BASELINE_LEVERS);
  // compute 4*0.1664*730=485.89 + ebs 16.00
  // db 0.356*730=259.88 + 500*0.138=69.00 + iops 0
  // nat 32.85 + 3072*0.045=138.24 ; egress (2048-100)*0.09=175.32 ; inter-az 1000*0.02=20
  // s3 5120*0.023=117.76 + 2.50 + 0.80
  const expected = 485.89 + 16 + 259.88 + 69 + 32.85 + 138.24 + 175.32 + 20 + 117.76 + 2.5 + 0.8;
  assert.ok(Math.abs(b.total - expected) < 0.05, `${b.total} vs ${expected}`);
});

test('optimized + savings = baseline for many lever combos', () => {
  const combos = [F.BASELINE_LEVERS, F.RECOMMENDED_LEVERS, { ...F.RECOMMENDED_LEVERS, spotNodes: 2, interfaceEndpoints: true }];
  for (const lv of combos) {
    const c = F.compare(D, lv);
    assert.equal(Math.round((c.optimized.total + c.savings) * 100), Math.round(c.baseline.total * 100));
  }
});

test('baseline levers give zero savings', () => {
  const c = F.compare(D, F.BASELINE_LEVERS);
  assert.equal(c.savings, 0);
  assert.equal(c.pctSaved, 0);
});

test('recommended levers save money', () => {
  const c = F.compare(D, F.RECOMMENDED_LEVERS);
  assert.ok(c.savings > 0 && c.pctSaved > 0 && c.pctSaved < 100);
});

test('edge inputs never produce NaN/Infinity', () => {
  const bad = [0, -5, NaN, Infinity, 'abc', '', null, undefined, 1e15, 10000000];
  for (const v of bad) {
    const inp = {}; F.INPUT_SPECS.forEach(s => inp[s.id] = v);
    for (const lv of [F.BASELINE_LEVERS, F.RECOMMENDED_LEVERS]) {
      const c = F.compare(inp, lv);
      for (const n of [c.baseline.total, c.optimized.total, c.savings, c.pctSaved]) assert.ok(Number.isFinite(n), String(v));
      c.optimized.lines.forEach(l => assert.ok(Number.isFinite(l.cost) && l.cost >= 0));
    }
  }
});

test('zero traffic: unit economics are null, not NaN', () => {
  const c = F.calc({ ...D, requests: 0, dau: 0 }, F.BASELINE_LEVERS);
  assert.equal(c.unit.per10kRequests, null);
  assert.equal(c.unit.perDau, null);
});

test('garbage levers are normalized', () => {
  const c = F.calc(D, { computeType: 'x', computeCount: -3, spotNodes: 999, dbClass: 'nope', cacheHitPct: 500 });
  assert.ok(Number.isFinite(c.total));
});

test('spot cannot drop below 2 non-spot nodes', () => {
  const c = F.calc(D, { computeCount: 4, spotNodes: 4 });
  assert.ok(c.lines.some(l => l.id === 'ec2-spot' && l.detail.startsWith('2 x')));
  assert.ok(c.warnings.length > 0);
});

test('Multi-AZ DB is never removable: db rate is always the Multi-AZ rate', () => {
  const c = F.calc(D, F.BASELINE_LEVERS);
  assert.ok(Math.abs(c.lines.find(l => l.id === 'rds-instance').cost - 259.88) < 0.01);
});

test('downsizing DB without cache raises a danger warning', () => {
  const c = F.calc(D, { dbClass: 'db.t3.large' });
  assert.ok(c.warnings.some(w => w.level === 'danger'));
  const ok = F.calc(D, { dbClass: 'db.t3.large', cache: true });
  assert.ok(!ok.warnings.some(w => w.level === 'danger' && /Database/.test(w.text)));
});

test('S3 gateway endpoint removes only the S3 share of NAT data fees', () => {
  const a = F.calc(D, F.BASELINE_LEVERS).lines.find(l => l.id === 'nat-data').cost;
  const b = F.calc(D, { s3GatewayEndpoint: true }).lines.find(l => l.id === 'nat-data').cost;
  assert.ok(Math.abs(b - a * 0.45) < 0.02);
});

test('tiered pricing', () => {
  assert.equal(F.tiered(0, [[10, 1], [Infinity, 0.5]]), 0);
  assert.equal(F.tiered(15, [[10, 1], [Infinity, 0.5]]), 12.5);
});
