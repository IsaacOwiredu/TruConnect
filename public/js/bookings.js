(() => {
  const api = window.TruConnectAPI;
  const hourLabel = (hour) => String(hour).padStart(2, '0') + ':00 GMT';
  function connectSlots(date, select, workerId) {
    let version = 0;
    async function refresh() {
      const current = ++version;
      const hint = select.parentElement.querySelector('small');
      if (hint) hint.textContent = 'Times update when you select a date.';
      if (!date.value) {
        const placeholder = api.el('option', 'Choose a date first');
        placeholder.value = '';
        select.replaceChildren(placeholder);
        select.disabled = true;
        return;
      }
      select.replaceChildren(api.el('option', 'Loading times…'));
      select.firstChild.value = '';
      select.disabled = true;
      if (!date.value) return;
      try {
        const { data } = await api.request('/api/v1/bookings/slots/' + encodeURIComponent(workerId) + '?date=' + encodeURIComponent(date.value));
        if (current !== version) return;
        const reasons = { unavailable: 'This professional is currently unavailable.', blocked: 'This date is blocked by the professional.',
          non_working_day: 'The professional does not work on this day. Choose another date.',
          past_date: 'Choose today or a future date.', no_remaining_slots: 'No remaining times on this date. Choose another date.' };
        if (hint) hint.textContent = data.hours.length ? 'Times are in Ghana time (GMT).' : (reasons[data.reason] || 'Choose another date.');
        const placeholder = api.el('option', data.hours.length ? 'Choose a time' : 'No available times');
        placeholder.value = '';
        select.replaceChildren(placeholder, ...data.hours.map((hour) => {
          const option = api.el('option', hourLabel(hour));
          option.value = String(hour);
          return option;
        }));
        select.disabled = !data.hours.length;
      } catch (error) {
        if (current === version) {
          select.replaceChildren(api.el('option', 'Could not load times'));
          select.firstChild.value = '';
          if (hint) hint.textContent = 'Could not load times. Change the date to try again.';
        }
      }
    }
    date.min = new Date().toISOString().slice(0, 10);
    date.addEventListener('change', refresh);
    return refresh;
  }
  const requestForm = document.querySelector('#booking-request-form');
  if (requestForm) {
    const date = requestForm.elements.preferredDate;
    const refreshSlots = connectSlots(date, requestForm.elements.slotHour, new URLSearchParams(location.search).get('id'));
    const requestedDate = new URLSearchParams(location.search).get('date');
    if (requestedDate && requestedDate >= date.min) {
      date.value = requestedDate;
      refreshSlots();
    }
    requestForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const button = requestForm.querySelector('button');
      const message = requestForm.querySelector('.form-message');
      if (requestForm.elements.slotHour.disabled || requestForm.elements.slotHour.value === '') {
        api.message(message, 'Choose an available date and time first.', true);
        return;
      }
      button.disabled = true;
      try {
        await api.request('/api/v1/bookings', {
          method: 'POST', csrf: true,
          body: JSON.stringify({
            workerId: new URLSearchParams(location.search).get('id'),
            details: requestForm.elements.details.value,
            location: requestForm.elements.location.value,
            preferredDate: date.value,
            slotHour: Number(requestForm.elements.slotHour.value),
          }),
        });
        requestForm.reset();
        refreshSlots();
        api.message(message, 'Booking request sent. Track it under My bookings in your dashboard.');
      } catch (error) {
        api.message(message, error.message, true);
      } finally {
        button.disabled = false;
      }
    });
  }

  const panel = document.querySelector('[data-booking-role]');
  if (!panel) return;
  const list = panel.querySelector('#booking-list');
  const message = panel.querySelector('#booking-list-message');
  const isWorker = panel.dataset.bookingRole === 'worker';
  const filter = document.querySelector('#booking-filter');
  let bookings = [];
  filter?.addEventListener('change', render);

  function button(label, action) {
    const node = api.el('button', label, 'button button-small button-outline');
    node.type = 'button';
    node.addEventListener('click', action);
    return node;
  }

  const statusLabel = (status) => ({
    pending: 'Requested', accepted: 'Accepted', in_progress: 'In progress',
    awaiting_confirmation: 'Awaiting confirmation', disputed: 'Under review',
    completed: 'Completed', cancelled: 'Cancelled', declined: 'Declined',
  })[status] || status;

  async function update(id, status, control, reason) {
    control.disabled = true;
    try {
      await api.request('/api/v1/bookings/' + id, { method: 'PATCH', csrf: true, body: JSON.stringify({ status, reason }) });
      await load();
      api.message(message, 'Booking updated.');
    } catch (error) {
      api.message(message, error.message, true);
    } finally {
      control.disabled = false;
    }
  }

  function reviewForm(id) {
    const form = api.el('form', undefined, 'dash-form');
    form.hidden = true;
    const scores = {};
    const ratingGroup = api.el('fieldset', undefined, 'rating-fields');
    ratingGroup.append(api.el('legend', 'Rate this completed booking'));
    for (const [key, label] of [['quality', 'Quality of work'], ['punctuality', 'Punctuality'], ['communication', 'Communication'], ['professionalism', 'Professionalism']]) {
      const field = api.el('label', label);
      const select = api.el('select');
      select.required = true;
      const placeholder = api.el('option', 'Choose 1 to 5');
      placeholder.value = '';
      select.append(placeholder);
      for (let score = 5; score >= 1; score--) {
        const option = api.el('option', String(score));
        option.value = String(score);
        select.append(option);
      }
      scores[key] = select;
      field.append(select);
      ratingGroup.append(field);
    }
    const bodyLabel = api.el('label', 'Your review');
    const body = api.el('textarea');
    body.required = true;
    body.minLength = 5;
    body.maxLength = 2000;
    bodyLabel.append(body);
    const submit = api.el('button', 'Submit review', 'button button-small');
    submit.type = 'submit';
    form.append(ratingGroup, bodyLabel, submit);
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      submit.disabled = true;
      try {
        await api.request('/api/v1/bookings/' + id + '/review', {
          method: 'POST', csrf: true, body: JSON.stringify({ scores: Object.fromEntries(Object.entries(scores).map(([key, field]) => [key, Number(field.value)])), body: body.value }),
        });
        await load();
        api.message(message, 'Review submitted for moderation.');
      } catch (error) {
        api.message(message, error.message, true);
      } finally {
        submit.disabled = false;
      }
    });
    return form;
  }

  async function load() {
    const { data } = await api.request('/api/v1/bookings/mine');
    bookings = data;
    document.dispatchEvent(new CustomEvent('bookings:loaded', { detail: data }));
    render();
  }

  async function cancel(id, control, reason) {
    control.disabled = true;
    try {
      await api.request('/api/v1/bookings/' + id + '/cancel', { method: 'POST', csrf: true, body: JSON.stringify({ reason }) });
      await load();
      api.message(message, 'Booking cancelled.');
    } catch (error) {
      api.message(message, error.message, true);
    } finally {
      control.disabled = false;
    }
  }

  function reasonForm(label, min, submitAction) {
    const form = api.el('form', undefined, 'dash-form');
    form.hidden = true;
    const fieldLabel = api.el('label', label);
    const field = api.el('textarea');
    field.required = true;
    field.minLength = min;
    field.maxLength = min === 10 ? 2000 : 1000;
    fieldLabel.append(field);
    const submit = api.el('button', 'Submit', 'button button-small');
    submit.type = 'submit';
    form.append(fieldLabel, submit);
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (field.value.trim().length < min) return;
      await submitAction(field.value.trim(), submit);
    });
    return form;
  }

  async function customerAction(id, action, payload, control) {
    control.disabled = true;
    try {
      await api.request('/api/v1/bookings/' + id + '/' + action, { method: 'POST', csrf: true, body: JSON.stringify(payload) });
      await load();
      api.message(message, action === 'confirm' ? 'Completion confirmed.' : 'Issue sent for admin review.');
    } catch (error) {
      api.message(message, error.message, true);
    } finally {
      control.disabled = false;
    }
  }

  function rescheduleForm(booking) {
    const form = api.el('form', undefined, 'dash-form');
    form.hidden = true;
    const dateLabel = api.el('label', 'New date');
    const date = api.el('input');
    date.type = 'date';
    date.required = true;
    const timeLabel = api.el('label', 'Available time (GMT)');
    const time = api.el('select');
    time.required = true;
    time.disabled = true;
    time.append(api.el('option', 'Choose a date first'));
    connectSlots(date, time, booking.workerId);
    dateLabel.append(date);
    timeLabel.append(time);
    const submit = api.el('button', 'Request new time', 'button button-small');
    submit.type = 'submit';
    form.append(dateLabel, timeLabel, submit);
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (time.disabled || time.value === '') return;
      submit.disabled = true;
      try {
        await api.request('/api/v1/bookings/' + booking.id + '/reschedule', {
          method: 'POST', csrf: true, body: JSON.stringify({ preferredDate: date.value, slotHour: Number(time.value) }),
        });
        await load();
        api.message(message, 'New time requested. The professional will need to accept it.');
      } catch (error) {
        api.message(message, error.message, true);
      } finally {
        submit.disabled = false;
      }
    });
    return form;
  }

  function render() {
    list.replaceChildren();
    const data = !filter || filter.value === 'all' ? bookings : bookings.filter((item) => item.status === filter.value);
    if (!data.length) {
      api.message(message, bookings.length ? 'No bookings match this filter.' : isWorker ? 'No booking requests yet.' : 'No bookings yet. Visit a professional profile to request a service.');
      return;
    }
    message.hidden = true;
    for (const booking of data) {
      const card = api.el('article', undefined, 'review-card');
      const heading = api.el('div', undefined, 'review-card-heading');
      heading.append(api.el('strong', isWorker ? booking.customerName : booking.workerName), api.el('span', statusLabel(booking.status), 'booking-status'));
      card.append(heading, api.el('p', booking.details), api.el('small', booking.location + ' · ' + booking.preferredDate + (booking.slotHour != null ? ' · ' + hourLabel(booking.slotHour) : '')));
      const stages = ['pending', 'accepted', 'in_progress', 'awaiting_confirmation', 'completed'];
      const stage = stages.indexOf(booking.status);
      if (stage >= 0) {
        const progress = api.el('ol', undefined, 'booking-progress');
        stages.forEach((key, index) => {
          const step = api.el('li', statusLabel(key), index <= stage ? 'reached' : '');
          if (index === stage) step.setAttribute('aria-current', 'step');
          progress.append(step);
        });
        card.append(progress);
      }
      if (booking.cancellationReason) card.append(api.el('p', 'Cancellation reason: ' + booking.cancellationReason));
      if (booking.issueReason) card.append(api.el('p', 'Issue: ' + booking.issueReason));
      if (booking.resolution) card.append(api.el('p', 'Resolution: ' + booking.resolution));
      card.append(button('Open conversation', () => {
        location.hash = 'messages';
        document.dispatchEvent(new CustomEvent('conversation:open', { detail: booking.id }));
      }));
      if (isWorker && ['pending', 'accepted', 'in_progress'].includes(booking.status)) {
        const actions = booking.status === 'pending' ? [['Accept', 'accepted']] : booking.status === 'accepted'
          ? [['Start job', 'in_progress']] : [['Request completion', 'awaiting_confirmation']];
        for (const [label, next] of actions) {
          const control = button(label, () => update(booking.id, next, control));
          card.append(control);
        }
        if (booking.status === 'pending') {
          const form = reasonForm('Reason for declining', 3, (reason, control) => update(booking.id, 'declined', control, reason));
          card.append(button('Decline', () => { form.hidden = !form.hidden; }), form);
        }
      }
      if (!isWorker && booking.status === 'awaiting_confirmation') {
        const confirm = button('Confirm completion', () => customerAction(booking.id, 'confirm', {}, confirm));
        card.append(confirm);
      }
      if (!isWorker && ['in_progress', 'awaiting_confirmation'].includes(booking.status)) {
        const form = reasonForm('Describe the issue for admin review', 10,
          (reason, control) => customerAction(booking.id, 'issue', { reason }, control));
        card.append(button('Raise an issue', () => { form.hidden = !form.hidden; }), form);
      }
      if (isWorker && ['in_progress', 'awaiting_confirmation'].includes(booking.status)) {
        const form = reasonForm('Describe the issue for admin review', 10, async (reason, submit) => {
          submit.disabled = true;
          try {
            await api.request('/api/v1/disputes/bookings/' + booking.id, {
              method: 'POST', csrf: true, body: JSON.stringify({ reason }),
            });
            await load();
            api.message(message, 'Dispute opened. Follow updates in Disputes.');
          } catch (error) { api.message(message, error.message, true); }
          finally { submit.disabled = false; }
        });
        card.append(button('Raise an issue', () => { form.hidden = !form.hidden; }), form);
      }
      if (booking.status === 'disputed') {
        card.append(button('View dispute', () => { location.hash = 'disputes'; }));
      }
      if (!isWorker && booking.status === 'completed' && !booking.reviewed) {
        const form = reviewForm(booking.id);
        card.append(button('Review professional', () => { form.hidden = !form.hidden; }), form);
      }
      if (!isWorker && ['pending', 'accepted'].includes(booking.status)) {
        const form = rescheduleForm(booking);
        card.append(button('Reschedule', () => { form.hidden = !form.hidden; }), form);
        const cancelForm = reasonForm('Cancellation reason', 3, (reason, control) => cancel(booking.id, control, reason));
        card.append(button('Cancel booking', () => { cancelForm.hidden = !cancelForm.hidden; }), cancelForm);
      }
      list.append(card);
    }
  }
  load().catch((error) => api.message(message, error.message, true));
})();
