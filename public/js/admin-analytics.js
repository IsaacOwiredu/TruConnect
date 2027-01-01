(() => {
  const form = document.querySelector('#analytics-filters');
  if (!form) return;
  const api = window.TruConnectAPI;
  const message = document.querySelector('#analytics-message');
  const exportLink = document.querySelector('#analytics-export');
  const fields = form.elements;
  const analyticsNav = document.querySelector('.dash-nav[href="#analytics"]');
  const overviewNav = document.querySelector('.dash-nav[href="/dashboard-admin.html"]');
  function navigation() {
    const selected = location.hash === '#analytics';
    analyticsNav?.classList.toggle('active', selected);
    overviewNav?.classList.toggle('active', !selected);
    if (selected) analyticsNav?.setAttribute('aria-current', 'location');
    else analyticsNav?.removeAttribute('aria-current');
  }
  window.addEventListener('hashchange', navigation);
  navigation();
  const day = 86400000;
  const key = (date) => date.toISOString().slice(0, 10);
  const today = key(new Date());
  fields.end.max = today;
  function preset(days) {
    fields.end.value = today;
    fields.start.value = key(new Date(Date.parse(today + 'T00:00:00Z') - (days - 1) * day));
  }
  preset(30);
  fields.preset.addEventListener('change', () => {
    if (fields.preset.value !== 'custom') { preset(Number(fields.preset.value)); load(); }
  });
  for (const field of [fields.start, fields.end]) field.addEventListener('change', () => { fields.preset.value = 'custom'; });
  form.addEventListener('submit', (event) => { event.preventDefault(); load(); });
  const label = (value) => value.replaceAll('_', ' ').replace(/^./, (c) => c.toUpperCase());
  const percent = (value) => value == null ? '—' : value + '%';
  const put = (id, ...nodes) => document.getElementById(id).replaceChildren(...nodes);
  const seriesInfo = [['customers', 'Customers', '#237459'], ['workers', 'Workers', '#6584bd'], ['bookings', 'Bookings', '#bb783f']];
  function svgNode(tag, attrs = {}, text) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    Object.entries(attrs).forEach(([key, value]) => node.setAttribute(key, value));
    if (text != null) node.textContent = text;
    return node;
  }
  function chart(points) {
    const svg = svgNode('svg', { viewBox: '0 0 680 245', role: 'img', 'aria-label': 'Registration and booking trends for selected period' });
    const max = Math.max(1, ...points.flatMap((p) => seriesInfo.map(([k]) => p[k])));
    const top = 15, bottom = 205, left = 42, right = 655;
    const x = (i) => points.length === 1 ? (left + right) / 2 : left + i * (right - left) / (points.length - 1);
    const y = (v) => bottom - v / max * (bottom - top);
    for (let i = 0; i <= 4; i++) {
      const value = max * i / 4;
      svg.append(svgNode('line', { x1: left, x2: right, y1: y(value), y2: y(value), stroke: '#e2e9e1' }),
        svgNode('text', { x: left - 7, y: y(value) + 4, 'text-anchor': 'end', 'font-size': 11, fill: '#526258' }, Number(value.toFixed(2))));
    }
    const ticks = new Set(Array.from({ length: Math.min(5, points.length) }, (_, i) => Math.round(i * (points.length - 1) / Math.max(1, Math.min(5, points.length) - 1))));
    ticks.forEach((i) => svg.append(svgNode('text', { x: x(i), y: 228, 'text-anchor': 'middle', 'font-size': 11, fill: '#526258' }, points[i].period.slice(5))));
    for (const [k, , color] of seriesInfo) {
      svg.append(svgNode('polyline', { points: points.map((p, i) => `${x(i)},${y(p[k])}`).join(' '), fill: 'none', stroke: color, 'stroke-width': 2.5, 'stroke-linejoin': 'round' }));
      if (points.length === 1) svg.append(svgNode('circle', { cx: x(0), cy: y(points[0][k]), r: 4, fill: color }));
    }
    const legend = api.el('div', undefined, 'analytics-legend');
    seriesInfo.forEach(([, name, color]) => {
      const item = api.el('span');
      item.append(svgNode('svg', { viewBox: '0 0 14 14', width: 14, height: 14, 'aria-hidden': 'true' }), document.createTextNode(name));
      item.firstChild.append(svgNode('circle', { cx: 7, cy: 7, r: 5, fill: color })); legend.append(item);
    });
    const details = api.el('details'); details.append(api.el('summary', 'View trend data'));
    const table = api.el('table', undefined, 'dash-table');
    const head = api.el('tr'); ['Period', 'Customers', 'Workers', 'Bookings'].forEach((v) => head.append(api.el('th', v)));
    const thead = api.el('thead'); thead.append(head); const tbody = api.el('tbody');
    points.forEach((p) => { const tr = api.el('tr'); [p.period, p.customers, p.workers, p.bookings].forEach((v) => tr.append(api.el('td', v))); tbody.append(tr); });
    table.append(thead, tbody); details.append(table); put('analytics-chart', svg, legend, details);
  }
  function bars(id, entries) {
    if (!entries.length) return put(id, api.el('p', 'No data in this period.', 'muted'));
    const max = Math.max(1, ...entries.map((e) => e[1]));
    put(id, ...entries.map(([name, value]) => {
      const row = api.el('div', undefined, 'analytics-bar');
      const caption = api.el('div'); caption.append(api.el('span', name), api.el('strong', value));
      const bar = api.el('progress'); bar.max = max; bar.value = value; bar.setAttribute('aria-label', name);
      row.append(caption, bar); return row;
    }));
  }
  function render(data) {
    const s = data.summary;
    const change = (n) => n == null ? 'No previous-period baseline' : `${n > 0 ? '+' : ''}${n}% vs previous period`;
    const cards = [ ['New customers', s.customers, 'Selected period'], ['New workers', s.workers, 'Selected period'],
      ['Bookings', s.bookings, change(s.bookingChange)], ['Registrations', s.customers + s.workers, change(s.registrationChange)],
      ['Completion rate', percent(s.completionRate), s.completed + ' completed'], ['Active accounts', s.activeAccounts, 'Current total'],
      ['Open disputes', s.openDisputes, s.disputesOpened + ' opened in period'],
      ['Avg. response', s.responseHours == null ? '—' : s.responseHours + ' h', s.responseCount + ' tracked responses'],
      ['Avg. resolution', s.resolutionHours == null ? '—' : s.resolutionHours + ' h', s.resolvedCount + ' resolved cases'] ];
    put('analytics-summary', ...cards.map(([title, value, note]) => {
      const card = api.el('article'); card.append(api.el('small', title), api.el('strong', value), api.el('span', note)); return card;
    }));
    chart(data.series);
    bars('analytics-bookings', Object.entries(data.bookingStatuses).map(([k, v]) => [label(k), v]));
    bars('analytics-services', data.services.map((v) => [v.name, v.count]));
    bars('analytics-disputes', Object.entries(data.disputeStatuses).map(([k, v]) => [label(k), v]));
    bars('analytics-decisions', Object.entries(data.disputeDecisions).map(([k, v]) => [label(k), v]));
    put('analytics-workers', ...data.workers.map((w) => {
      const tr = api.el('tr');
      [w.name, w.total, w.completed, percent(w.completionRate), w.disputed, w.rating == null ? '—' : `${w.rating.toFixed(1)} / 5 (${w.ratingCount})`, w.responseHours == null ? '—' : w.responseHours + ' h'].forEach((v) => tr.append(api.el('td', v)));
      return tr;
    }));
    if (!data.workers.length) { const tr = api.el('tr'); const td = api.el('td', 'No bookings in this period.'); td.colSpan = 7; tr.append(td); put('analytics-workers', tr); }
  }
  let version = 0;
  async function load() {
    const current = ++version;
    const start = fields.start.value, end = fields.end.value;
    exportLink.removeAttribute('href'); exportLink.setAttribute('aria-disabled', 'true');
    if (!start || !end || start > end || end > today || (Date.parse(end) - Date.parse(start)) / day >= 366) {
      return api.message(message, 'Choose a valid range of up to 366 days ending today or earlier.', true);
    }
    const query = new URLSearchParams({ start, end });
    if (fields.unit.value) query.set('unit', fields.unit.value);
    api.message(message, 'Loading analytics…');
    try {
      const { data } = await api.request('/api/v1/admin/analytics?' + query);
      if (current !== version) return;
      render(data); message.hidden = true;
      query.set('format', 'csv'); exportLink.href = '/api/v1/admin/analytics?' + query;
      exportLink.removeAttribute('aria-disabled');
    } catch (error) { if (current === version) api.message(message, error.message, true); }
  }
  document.querySelector('#refresh-admin')?.addEventListener('click', load);
  load();
})();
