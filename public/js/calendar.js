(() => {
  const api = window.TruConnectAPI;
  const view = document.querySelector('.calendar-view');
  const settings = document.querySelector('#calendar-settings');
  const dayKey = (date) => date.toISOString().slice(0, 10);
  const today = dayKey(new Date());
  const hourLabel = (hour) => String(hour).padStart(2, '0') + ':00';
  let bookings = [];
  let month = new Date(today.slice(0, 7) + '-01T00:00:00Z');
  let selected = today;

  function control(text, action) {
    const button = api.el('button', text, 'calendar-control');
    button.type = 'button';
    button.addEventListener('click', action);
    return button;
  }

  function render() {
    if (!view) return;
    view.replaceChildren();
    const toolbar = api.el('div', undefined, 'calendar-toolbar');
    const shift = (amount) => {
      month = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + amount, 1));
      selected = dayKey(month);
      render();
    };
    const previous = control('‹', () => shift(-1));
    previous.setAttribute('aria-label', 'Previous month');
    const next = control('›', () => shift(1));
    next.setAttribute('aria-label', 'Next month');
    toolbar.append(previous, api.el('strong', month.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })), next,
      control('Today', () => { selected = today; month = new Date(today.slice(0, 7) + '-01T00:00:00Z'); render(); }));
    const grid = api.el('div', undefined, 'calendar-grid');
    for (const name of ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']) grid.append(api.el('span', name, 'calendar-weekday'));
    const offset = (month.getUTCDay() + 6) % 7;
    for (let index = 0; index < offset; index++) grid.append(api.el('span'));
    const count = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 0)).getUTCDate();
    for (let day = 1; day <= count; day++) {
      const key = dayKey(new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth(), day)));
      const jobs = bookings.filter((item) => item.preferredDate === key);
      const cell = control(String(day), () => { selected = key; render(); });
      cell.className = 'calendar-day' + (key === selected ? ' selected' : '') + (key === today ? ' today' : '');
      cell.setAttribute('aria-label', key + ', ' + jobs.length + ' bookings');
      cell.setAttribute('aria-pressed', String(key === selected));
      if (jobs.length) cell.append(api.el('small', jobs.length + (jobs.length === 1 ? ' job' : ' jobs')));
      grid.append(cell);
    }
    const agenda = api.el('div', undefined, 'calendar-agenda');
    agenda.append(api.el('h3', 'Schedule · ' + selected));
    const jobs = bookings.filter((item) => item.preferredDate === selected).sort((a, b) => (a.slotHour ?? 0) - (b.slotHour ?? 0));
    if (!jobs.length) agenda.append(api.el('p', 'No bookings on this date.', 'muted'));
    for (const job of jobs) {
      const row = api.el('p', (job.slotHour == null ? 'Time not set' : hourLabel(job.slotHour) + ' GMT') + ' · ' +
        (document.body.classList.contains('worker-workspace') ? job.customerName : job.workerName) + ' · ' + job.status);
      agenda.append(row);
    }
    view.append(toolbar, grid, agenda);
  }
  if (view) {
    document.addEventListener('bookings:loaded', ({ detail }) => {
      bookings = detail.filter((item) => ['pending', 'accepted', 'in_progress', 'awaiting_confirmation', 'disputed', 'completed'].includes(item.status));
      render();
    });
    render();
  }
  if (!settings) return;
  const status = document.querySelector('#calendar-settings-message');
  const blockedList = document.querySelector('#blocked-dates');
  const blockedInput = document.querySelector('#blocked-date-input');
  let blocked = [];
  function showBlocked() {
    blockedList.replaceChildren();
    for (const date of [...blocked].sort()) {
      const chip = api.el('span', date, 'blocked-chip');
      chip.append(control('Remove', () => { blocked = blocked.filter((item) => item !== date); showBlocked(); }));
      blockedList.append(chip);
    }
  }
  for (const [name, max] of [['startHour', 23], ['endHour', 24]]) {
    const select = settings.elements[name];
    for (let hour = name === 'endHour' ? 1 : 0; hour <= max; hour++) {
      const option = api.el('option', hourLabel(hour));
      option.value = String(hour);
      select.append(option);
    }
  }
  blockedInput.min = today;
  document.querySelector('#add-blocked-date').addEventListener('click', () => {
    if (!blockedInput.value || !blockedInput.reportValidity()) return;
    if (!blocked.includes(blockedInput.value)) blocked.push(blockedInput.value);
    blockedInput.value = '';
    showBlocked();
  });
  api.request('/api/v1/workers/me/calendar').then(({ data }) => {
    settings.querySelectorAll('[name="weekly"]').forEach((input) => { input.checked = data.weekly.includes(Number(input.value)); });
    settings.elements.startHour.value = String(data.startHour);
    settings.elements.endHour.value = String(data.endHour);
    blocked = data.blockedDates || [];
    showBlocked();
  }).catch((error) => api.message(status, error.message, true));
  settings.addEventListener('submit', async (event) => {
    event.preventDefault();
    const startHour = Number(settings.elements.startHour.value);
    const endHour = Number(settings.elements.endHour.value);
    if (endHour <= startHour) return api.message(status, 'End time must be after start time.', true);
    const submit = settings.querySelector('[type="submit"]');
    submit.disabled = true;
    try {
      await api.request('/api/v1/workers/me/calendar', {
        method: 'PUT', csrf: true,
        body: JSON.stringify({
          weekly: [...settings.querySelectorAll('[name="weekly"]:checked')].map((input) => Number(input.value)),
          startHour, endHour, blockedDates: blocked,
        }),
      });
      api.message(status, 'Working hours saved.');
    } catch (error) {
      api.message(status, error.message, true);
    } finally {
      submit.disabled = false;
    }
  });
})();
