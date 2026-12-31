(() => {
  const panel = document.querySelector('#messages');
  if (!panel) return;
  const api = window.TruConnectAPI;
  const list = panel.querySelector('#conversation-list');
  const history = panel.querySelector('#chat-history');
  const title = panel.querySelector('#chat-title');
  const form = panel.querySelector('#chat-form');
  const status = panel.querySelector('#message-status');
  const older = panel.querySelector('#older-messages');
  let selected = '';
  let conversations = [];
  let loaded = new Map();
  let busy = false;

  function renderHistory() {
    const atBottom = history.scrollHeight - history.scrollTop - history.clientHeight < 40;
    const nodes = [...loaded.values()].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt) || a.id.localeCompare(b.id)).map((item) => {
      const bubble = api.el('article', undefined, 'chat-bubble' + (item.own ? ' own' : ''));
      bubble.append(api.el('p', item.body), api.el('small', (item.own ? 'You · ' : '') + new Date(item.createdAt).toLocaleString()));
      return bubble;
    });
    history.replaceChildren(...nodes);
    if (atBottom) history.scrollTop = history.scrollHeight;
  }

  function renderList() {
    list.replaceChildren();
    for (const item of conversations) {
      const control = api.el('button', undefined, 'conversation-button' + (selected === item.bookingId ? ' selected' : ''));
      control.type = 'button';
      control.append(api.el('strong', item.participant + (item.unread ? ' · ' + item.unread + ' new' : '')),
        api.el('small', item.lastMessage || 'Booking · ' + item.preferredDate));
      control.addEventListener('click', () => open(item.bookingId));
      list.append(control);
    }
    const unread = conversations.reduce((sum, item) => sum + item.unread, 0);
    document.querySelector('#message-badge').textContent = unread ? String(unread) : '';
    if (!conversations.length) api.message(status, 'Conversations appear when you have a booking.');
    else status.hidden = true;
  }

  async function refreshList() {
    conversations = (await api.request('/api/v1/messages')).data;
    renderList();
  }

  async function refreshHistory(id) {
    const { data } = await api.request('/api/v1/messages/' + id);
    if (selected !== id) return;
    let changed = false;
    for (const item of data) {
      if (!loaded.has(item.id)) changed = true;
      loaded.set(item.id, item);
    }
    if (changed) renderHistory();
    if (data.length < 100) older.hidden = true;
    else older.hidden = false;
    if (conversations.find((item) => item.bookingId === id)?.unread && !document.hidden && location.hash === '#messages') {
      await api.request('/api/v1/messages/' + id + '/read', { method: 'POST', csrf: true });
      await refreshList();
    }
  }

  async function open(id) {
    selected = id;
    loaded = new Map();
    history.replaceChildren();
    const item = conversations.find((entry) => entry.bookingId === id);
    title.textContent = item ? item.participant + ' · ' + item.preferredDate : 'Booking conversation';
    form.hidden = false;
    older.hidden = true;
    renderList();
    try {
      await refreshHistory(id);
      history.scrollTop = history.scrollHeight;
    } catch (error) {
      api.message(status, error.message, true);
    }
  }

  older.addEventListener('click', async () => {
    const first = [...loaded.values()].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt))[0];
    if (!first) return;
    const id = selected;
    older.disabled = true;
    try {
      const { data } = await api.request('/api/v1/messages/' + id + '?before=' + encodeURIComponent(first.createdAt));
      if (id !== selected) return;
      const height = history.scrollHeight;
      data.forEach((item) => loaded.set(item.id, item));
      renderHistory();
      history.scrollTop += history.scrollHeight - height;
      if (data.length < 100) older.hidden = true;
    } catch (error) {
      api.message(status, error.message, true);
    } finally {
      older.disabled = false;
    }
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const id = selected;
    const body = form.elements.body.value.trim();
    if (!id || !body) return;
    const button = form.querySelector('button');
    button.disabled = true;
    try {
      const { data } = await api.request('/api/v1/messages/' + id, { method: 'POST', csrf: true, body: JSON.stringify({ body }) });
      form.reset();
      if (selected === id) {
        loaded.set(data.id, data);
        renderHistory();
        history.scrollTop = history.scrollHeight;
      }
      await refreshList();
    } catch (error) {
      api.message(status, error.message, true);
    } finally {
      button.disabled = false;
    }
  });

  document.addEventListener('conversation:open', ({ detail }) => open(detail));
  async function poll() {
    if (busy || document.hidden) return;
    busy = true;
    try {
      await refreshList();
      if (selected && location.hash === '#messages') await refreshHistory(selected);
    } catch (error) {
      api.message(status, error.message, true);
    } finally {
      busy = false;
    }
  }
  poll();
  setInterval(poll, 5000);
  document.addEventListener('visibilitychange', poll);
  window.addEventListener('hashchange', poll);
})();
