(() => {
  const list = document.querySelector('#booking-issues-list');
  if (!list) return;
  const api = window.TruConnectAPI;
  const message = document.querySelector('#booking-issues-message');
  async function load() {
    const { data } = await api.request('/api/v1/admin/booking-issues');
    list.replaceChildren();
    message.hidden = true;
    if (!data.length) return api.message(message, 'No booking issues awaiting review.');
    for (const item of data) {
      const card = api.el('article', undefined, 'review-card');
      card.append(api.el('strong', item.customerName + ' · ' + item.workerName), api.el('small', item.date),
        api.el('p', item.details), api.el('p', 'Issue: ' + item.reason));
      const form = api.el('form', undefined, 'dash-form');
      const label = api.el('label', 'Resolution');
      const select = api.el('select');
      for (const [value, text] of [['completed', 'Complete booking'], ['cancelled', 'Cancel booking']]) {
        const option = api.el('option', text);
        option.value = value;
        select.append(option);
      }
      label.append(select);
      const noteLabel = api.el('label', 'Explanation for both participants');
      const note = api.el('textarea');
      note.required = true;
      note.minLength = 3;
      note.maxLength = 1000;
      noteLabel.append(note);
      const submit = api.el('button', 'Resolve issue', 'button button-small');
      submit.type = 'submit';
      form.append(label, noteLabel, submit);
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        submit.disabled = true;
        try {
          await api.request('/api/v1/admin/booking-issues/' + item.id + '/resolve', {
            method: 'POST', csrf: true, body: JSON.stringify({ status: select.value, resolution: note.value }),
          });
          await load();
          api.message(message, 'Issue resolved.');
        } catch (error) {
          api.message(message, error.message, true);
        } finally {
          submit.disabled = false;
        }
      });
      card.append(form);
      list.append(card);
    }
  }
  load().catch((error) => api.message(message, error.message, true));
})();
