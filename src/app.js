(function () {
  'use strict';
  var F = window.FinOps;
  var $ = function (id) { return document.getElementById(id); };
  var COLORS = { Compute: 'var(--c-compute)', Database: 'var(--c-db)', Cache: 'var(--c-cache)', Networking: 'var(--c-net)', Storage: 'var(--c-storage)' };
  var CATS = Object.keys(COLORS);

  var inputsState = F.defaultInputs();
  var leversState = Object.assign({}, F.BASELINE_LEVERS);

  function el(tag, attrs, children) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === 'text') n.textContent = attrs[k];
      else n.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) { if (c) n.appendChild(c); });
    return n;
  }

  var money = function (n) { return '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
  var money4 = function (n) { return n === null ? 'n/a' : '$' + n.toLocaleString('en-US', { minimumFractionDigits: 4, maximumFractionDigits: 4 }); };

  var ec2Opts = Object.keys(F.PRICING.ec2).map(function (k) { var p = F.PRICING.ec2[k]; return [k, k + ' (' + p.vcpu + ' vCPU, ' + p.ram + ' GB)']; });
  var dbOpts = Object.keys(F.PRICING.rds).map(function (k) { var p = F.PRICING.rds[k]; return [k, k + ' (' + p.vcpu + ' vCPU, ' + p.ram + ' GB)']; });

  var LEVER_GROUPS = [
    { title: 'Compute', items: [
      { key: 'computeType', type: 'select', label: 'Instance type', opts: ec2Opts },
      { key: 'computeCount', type: 'range', label: 'Node count', min: 1, max: 12, step: 1, hint: 'Keep at least 2 nodes across 2 AZs.' },
      { key: 'savingsPlan', type: 'check', label: '1-year Compute Savings Plan (no upfront)' },
      { key: 'spotNodes', type: 'range', label: 'Spot nodes (stateless only)', min: 0, max: 10, step: 1, hint: 'Capped so at least 2 non-Spot nodes remain.' }
    ] },
    { title: 'Database', items: [
      { key: 'dbClass', type: 'select', label: 'RDS PostgreSQL class', opts: dbOpts },
      { key: 'dbMultiAz', type: 'check-locked', label: 'Multi-AZ standby (required in production)', hint: 'Locked on. Removing the standby would cut cost 50% but removes automatic failover.' },
      { key: 'dbReserved', type: 'check', label: '1-year Reserved Instance (no upfront)' }
    ] },
    { title: 'Cache', items: [
      { key: 'cache', type: 'check', label: 'ElastiCache Redis (Multi-AZ, 2+ nodes)' },
      { key: 'cacheHitPct', type: 'range', label: 'Cache hit rate', min: 0, max: 95, step: 5, unit: '%', showIf: 'cache', hint: 'Cuts cross-AZ app-to-DB traffic by this share.' }
    ] },
    { title: 'Networking', items: [
      { key: 's3GatewayEndpoint', type: 'check', label: 'S3 Gateway VPC endpoint (free)' },
      { key: 'interfaceEndpoints', type: 'check', label: 'Interface VPC endpoints for other AWS services' },
      { key: 'interfaceEndpointCount', type: 'range', label: 'Interface endpoints', min: 1, max: 10, step: 1, showIf: 'interfaceEndpoints', hint: '$0.01/hr per endpoint per AZ. Can cost more than it saves.' },
      { key: 'cdn', type: 'check', label: 'CloudFront CDN for user egress' },
      { key: 'cdnSharePct', type: 'range', label: 'Egress served via CDN', min: 0, max: 100, step: 5, unit: '%', showIf: 'cdn' }
    ] },
    { title: 'Storage', items: [
      { key: 'lifecycle', type: 'check', label: 'S3 lifecycle policy to Standard-IA' },
      { key: 'coldPct', type: 'range', label: 'Data not read in 30+ days', min: 0, max: 100, step: 5, unit: '%', showIf: 'lifecycle' },
      { key: 'coldRetrievalPct', type: 'range', label: 'Cold data retrieved per month', min: 0, max: 100, step: 5, unit: '%', showIf: 'lifecycle' }
    ] }
  ];

  var leverCtrls = {};

  function buildLevers() {
    var root = $('levers');
    LEVER_GROUPS.forEach(function (g) {
      var fs = el('fieldset', {}, [el('legend', { text: g.title })]);
      g.items.forEach(function (it) {
        var id = 'lv-' + it.key;
        var row = el('div', { 'class': 'row' });
        var ctl = el('div', { 'class': 'ctl' });
        var input, out = null;
        if (it.type === 'select') {
          input = el('select', { id: id });
          it.opts.forEach(function (o) { input.appendChild(el('option', { value: o[0], text: o[1] })); });
          input.addEventListener('change', function () { leversState[it.key] = input.value; render(); });
          ctl.appendChild(input);
        } else if (it.type === 'range') {
          input = el('input', { id: id, type: 'range', min: it.min, max: it.max, step: it.step });
          out = el('output', { 'for': id });
          input.addEventListener('input', function () { leversState[it.key] = Number(input.value); render(); });
          ctl.appendChild(input); ctl.appendChild(out);
        } else {
          input = el('input', { id: id, type: 'checkbox' });
          if (it.type === 'check-locked') { input.checked = true; input.disabled = true; }
          else input.addEventListener('change', function () { leversState[it.key] = input.checked; render(); });
          ctl.appendChild(input);
        }
        row.appendChild(el('label', { 'for': id, text: it.label }));
        row.appendChild(ctl);
        if (it.hint) row.appendChild(el('p', { 'class': 'hint', text: it.hint }));
        fs.appendChild(row);
        leverCtrls[it.key] = { input: input, out: out, row: row, item: it };
      });
      root.appendChild(fs);
    });
  }

  function syncLevers() {
    var l = F.normalizeLevers(leversState);
    Object.keys(leverCtrls).forEach(function (k) {
      var c = leverCtrls[k];
      if (c.item.type === 'check-locked') return;
      if (c.item.type === 'check') c.input.checked = !!l[k];
      else c.input.value = l[k];
      if (c.out) c.out.textContent = l[k] + (c.item.unit || '');
      if (c.item.showIf) c.row.style.display = l[c.item.showIf] ? '' : 'none';
    });
  }

  var inputEls = {};
  function buildInputs() {
    var root = $('inputs');
    F.INPUT_SPECS.forEach(function (s) {
      var id = 'in-' + s.id;
      var input = el('input', { id: id, type: 'number', inputmode: 'decimal', step: 'any', value: String(s.def) });
      input.addEventListener('input', function () {
        inputsState[s.id] = input.value === '' ? 0 : Number(input.value);
        var n = F.normalizeInputs(inputsState)[s.id];
        var changed = !isFinite(inputsState[s.id]) || inputsState[s.id] !== n;
        flag(input, s, changed);
        render();
      });
      input.addEventListener('change', function () {
        var n = F.normalizeInputs(inputsState)[s.id];
        input.value = String(n);
        inputsState[s.id] = n;
        render();
      });
      inputEls[s.id] = input;
      root.appendChild(el('div', { 'class': 'field' }, [
        el('label', { 'for': id, text: s.label + ' (' + s.unit + ')' }),
        input
      ]));
    });
  }

  var adjusted = {};
  function flag(input, s, changed) {
    input.classList.toggle('adjusted', changed);
    if (changed) adjusted[s.id] = s.label + ' must be between ' + s.min.toLocaleString('en-US') + ' and ' + s.max.toLocaleString('en-US') + '. The model used the nearest valid value.';
    else delete adjusted[s.id];
    $('input-note').textContent = Object.keys(adjusted).map(function (k) { return adjusted[k]; }).join(' ');
  }

  function renderChart(cmp) {
    var max = Math.max(cmp.baseline.total, cmp.optimized.total, 0.01);
    var chart = $('chart');
    chart.textContent = '';
    [['Baseline', cmp.baseline], ['Optimized', cmp.optimized]].forEach(function (pair) {
      var res = pair[1];
      var track = el('div', { 'class': 'track', role: 'img', 'aria-label': pair[0] + ' ' + money(res.total) });
      CATS.forEach(function (c) {
        var v = res.byCategory[c];
        if (v <= 0) return;
        var seg = el('div', { 'class': 'seg', title: c + ': ' + money(v) });
        seg.style.width = (v / max * 100) + '%';
        seg.style.background = COLORS[c];
        track.appendChild(seg);
      });
      chart.appendChild(el('div', { 'class': 'bar-row' }, [
        el('span', { 'class': 'name', text: pair[0] }), track, el('span', { 'class': 'val', text: money(res.total) })
      ]));
    });
    var legend = $('legend');
    legend.textContent = '';
    CATS.forEach(function (c) {
      var i = el('i'); i.style.background = COLORS[c];
      legend.appendChild(el('span', {}, [i, document.createTextNode(c + ': ' + money(cmp.baseline.byCategory[c]) + ' to ' + money(cmp.optimized.byCategory[c]))]));
    });
  }

  function renderTables(cmp) {
    var body = $('lines-body');
    body.textContent = '';
    var baseById = {};
    cmp.baseline.lines.forEach(function (ln) { baseById[ln.id] = ln; });
    var optById = {};
    cmp.optimized.lines.forEach(function (ln) { optById[ln.id] = ln; });
    var order = [];
    var seen = {};
    cmp.baseline.lines.concat(cmp.optimized.lines).forEach(function (ln) { if (!seen[ln.id]) { seen[ln.id] = 1; order.push(ln); } });
    CATS.forEach(function (c) {
      var rows = order.filter(function (ln) { return ln.category === c; });
      if (!rows.length) return;
      body.appendChild(el('tr', { 'class': 'cat' }, [el('td', { colspan: 5, text: c })]));
      rows.forEach(function (ln) {
        var b = baseById[ln.id], o = optById[ln.id];
        var shown = o || b;
        body.appendChild(el('tr', {}, [
          el('td', { text: c }), el('td', { text: shown.label }), el('td', { 'class': 'calc', text: shown.detail }),
          el('td', { 'class': 'num', text: b ? money(b.cost) : '$0.00' }),
          el('td', { 'class': 'num', text: o ? money(o.cost) : '$0.00' })
        ]));
      });
    });
    var foot = $('lines-foot');
    foot.textContent = '';
    foot.appendChild(el('tr', {}, [el('td', { colspan: 3, text: 'Total per month' }), el('td', { 'class': 'num', text: money(cmp.baseline.total) }), el('td', { 'class': 'num', text: money(cmp.optimized.total) })]));

    var ub = $('unit-body');
    ub.textContent = '';
    [['Cost per 10,000 API requests', 'per10kRequests'], ['Cost per daily active user', 'perDau']].forEach(function (m) {
      ub.appendChild(el('tr', {}, [el('td', { text: m[0] }), el('td', { 'class': 'num', text: money4(cmp.baseline.unit[m[1]]) }), el('td', { 'class': 'num', text: money4(cmp.optimized.unit[m[1]]) })]));
    });
  }

  function renderWarnings(cmp) {
    var w = $('warnings');
    w.textContent = '';
    cmp.optimized.warnings.forEach(function (x) {
      w.appendChild(el('div', { 'class': 'alert ' + x.level, role: x.level === 'danger' ? 'alert' : 'status', text: (x.level === 'danger' ? 'Availability risk: ' : 'Caution: ') + x.text }));
    });
  }

  function render() {
    var cmp = F.compare(inputsState, leversState);
    $('sum-base').textContent = money(cmp.baseline.total);
    $('sum-opt').textContent = money(cmp.optimized.total);
    var saved = cmp.savings;
    $('sum-save').textContent = (saved < 0 ? '-' : '') + money(Math.abs(saved));
    $('sum-pct').textContent = cmp.pctSaved.toFixed(1) + '%';
    ['card-save', 'card-pct'].forEach(function (id) { $(id).className = 'card ' + (saved < 0 ? 'bad' : 'good'); });
    syncLevers();
    renderChart(cmp);
    renderTables(cmp);
    renderWarnings(cmp);
  }

  function resetAll() {
    inputsState = F.defaultInputs();
    leversState = Object.assign({}, F.BASELINE_LEVERS);
    F.INPUT_SPECS.forEach(function (s) { inputEls[s.id].value = String(s.def); inputEls[s.id].classList.remove('adjusted'); });
    adjusted = {};
    $('input-note').textContent = '';
    render();
  }

  buildLevers();
  buildInputs();
  $('btn-reset').addEventListener('click', resetAll);
  $('btn-recommend').addEventListener('click', function () { leversState = Object.assign({}, F.RECOMMENDED_LEVERS); render(); });
  render();
})();
