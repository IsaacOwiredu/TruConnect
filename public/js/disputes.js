(() => {
  const panel = document.querySelector('[data-disputes]');
  if (!panel) return;
  const api = window.TruConnectAPI;
  const admin = panel.dataset.disputes === 'admin';
  const list = panel.querySelector('[data-dispute-list]');
  const message = panel.querySelector('[data-dispute-message]');
  const labels = { reported: 'Reported', under_review: 'Under review', awaiting_evidence: 'Information requested', decision_made: 'Decision made', review_requested: 'Review requested', evidence: 'Evidence added' };
  const button = (text) => { const node = api.el('button', text, 'button button-small'); node.type = 'submit'; return node; };
  function actionForm(item, kind, title) {
    const form = api.el('form', undefined, 'dash-form dispute-form');
    const label = api.el('label', title);
    const text = api.el('textarea');
    text.required = true; text.minLength = 3; text.maxLength = 2000; text.rows = 3;
    label.append(text); form.append(label);
    let decision;
    let file;
    if (kind === 'decision_made') {
      const field = api.el('label', 'Booking outcome');
      decision = api.el('select');
      for (const [value, name] of [['completed', 'Complete booking'], ['cancelled', 'Cancel booking']]) {
        const option = api.el('option', name); option.value = value; decision.append(option);
      }
      field.append(decision); form.append(field);
    }
    if (kind === 'evidence') {
      const field = api.el('label', 'Attachment (optional, up to 5 MB, shared with the other participant and admins)');
      file = api.el('input'); file.type = 'file'; file.accept = '.pdf,.jpg,.jpeg,.png,.webp';
      field.append(file); form.append(field);
    }
    const submit = button(kind === 'decision_made' ? 'Record decision' : kind === 'review_request' ? 'Request review' : 'Submit');
    form.append(submit);
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (file?.files[0]?.size > 5 * 1024 * 1024) return api.message(message, 'Choose a file up to 5 MB.', true);
      submit.disabled = true;
      try {
        const payload = { kind, text: text.value.trim(), ...(decision ? { decision: decision.value } : {}) };
        let body = JSON.stringify(payload);
        if (file?.files[0]) {
          body = new FormData();
          Object.entries(payload).forEach(([key, value]) => body.append(key, value));
          body.append('file', file.files[0]);
        }
        await api.request('/api/v1/disputes/' + item.id + '/activity', { method: 'POST', csrf: true, body });
        await load(); api.message(message, 'Dispute updated.');
      } catch (error) { api.message(message, error.message, true); }
      finally { submit.disabled = false; }
    });
    return form;
  }
  function addAction(card, item, kind, title) {
    const details = api.el('details', undefined, 'dispute-action');
    details.append(api.el('summary', title), actionForm(item, kind, title)); card.append(details);
  }
  async function load() {
    const { data } = await api.request('/api/v1/disputes');
    list.replaceChildren(); message.hidden = true;
    if (!data.length) return api.message(message, 'No disputes yet. Booking disputes will appear here.');
    for (const item of data) {
      const card = api.el('article', undefined, 'review-card dispute-card');
      const heading = api.el('div', undefined, 'review-card-heading');
      heading.append(api.el('strong', item.customer + ' · ' + item.worker), api.el('span', labels[item.status], 'booking-status'));
      card.append(heading, api.el('small', item.booking?.preferredDate || ''), api.el('p', item.booking?.details || ''), api.el('p', 'Issue: ' + item.reason));
      const timeline = api.el('ol', undefined, 'dispute-timeline');
      for (const entry of item.history) {
        const row = api.el('li');
        row.append(api.el('strong', (labels[entry.kind] || entry.kind.replaceAll('_', ' ')) + ' · ' + entry.actor),
          api.el('small', new Date(entry.createdAt).toLocaleString()), api.el('p', entry.text));
        if (entry.attachment) {
          const link = api.el('a', 'Download ' + entry.attachment.name, 'text-link');
          link.href = '/api/v1/disputes/' + item.id + '/attachments/' + entry.attachment.id; row.append(link);
        }
        timeline.append(row);
      }
      card.append(timeline);
      if (admin && item.status !== 'decision_made') {
        if (item.status !== 'under_review') addAction(card, item, 'under_review', 'Start review');
        addAction(card, item, 'awaiting_evidence', 'Request information');
        addAction(card, item, 'decision_made', 'Record decision');
      } else if (!admin && item.status === 'decision_made' && !item.reviewUsed) {
        addAction(card, item, 'review_request', 'Request a decision review');
      } else if (!admin && item.status !== 'decision_made') {
        addAction(card, item, 'evidence', 'Add evidence or information');
      }
    }
  }
  panel.querySelector('[data-dispute-refresh]')?.addEventListener('click', () => load().catch((error) => api.message(message, error.message, true)));
  load().catch((error) => api.message(message, error.message, true));
})();
