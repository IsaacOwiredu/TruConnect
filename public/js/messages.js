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
  let stream;
  let typingTimer;
  let lastTyping = 0;
  let searchTimer;
  let searchVersion = 0;
  const context = api.el('p', '', 'chat-context');
  const typingNote = api.el('p', '', 'chat-typing');
  typingNote.setAttribute('role', 'status');
  const listSearch = api.el('input', undefined, 'chat-search');
  listSearch.type = 'search';
  listSearch.placeholder = 'Find a conversation';
  listSearch.setAttribute('aria-label', 'Find a conversation');
  list.before(listSearch);
  const search = api.el('input', undefined, 'chat-search');
  search.type = 'search';
  search.maxLength = 100;
  search.placeholder = 'Search this conversation';
  search.setAttribute('aria-label', 'Search this conversation');
  search.hidden = true;
  const searchResults = api.el('div', undefined, 'chat-search-results');
  searchResults.hidden = true;
  title.after(context, search, searchResults);
  history.after(typingNote);
  listSearch.addEventListener('input', renderList);

  function renderHistory() {
    const atBottom = history.scrollHeight - history.scrollTop - history.clientHeight < 40;
    const nodes = [...loaded.values()].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt) || a.id.localeCompare(b.id)).map((item) => {
      const bubble = api.el('article', undefined, 'chat-bubble' + (item.own ? ' own' : ''));
      const receipt = item.own ? ' · ' + (item.readAt ? 'Read' : item.deliveredAt ? 'Delivered' : 'Sent') : '';
      bubble.append(api.el('p', item.body), api.el('small', (item.own ? 'You · ' : '') + new Date(item.createdAt).toLocaleString() + receipt));
      return bubble;
    });
    history.replaceChildren(...nodes);
    if (atBottom) history.scrollTop = history.scrollHeight;
  }

  function renderList() {
    list.replaceChildren();
    for (const item of conversations) {
      if (!(item.participant + ' ' + item.lastMessage + ' ' + item.details).toLowerCase().includes(listSearch.value.trim().toLowerCase())) continue;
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
      if (JSON.stringify(loaded.get(item.id)) !== JSON.stringify(item)) changed = true;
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
    if (stream) stream.close();
    if (selected && selected !== id) stopTyping(selected);
    selected = id;
    loaded = new Map();
    history.replaceChildren();
    const item = conversations.find((entry) => entry.bookingId === id);
    title.textContent = item ? item.participant + ' · ' + item.preferredDate : 'Booking conversation';
    context.textContent = item ? item.details + ' · ' + item.location + ' · ' + item.preferredDate +
      (item.slotHour == null ? '' : ' ' + String(item.slotHour).padStart(2, '0') + ':00 GMT') +
      ' · ' + item.status.replaceAll('_', ' ') : '';
    search.hidden = false;
    search.value = '';
    searchResults.hidden = true;
    typingNote.textContent = '';
    form.hidden = false;
    older.hidden = true;
    renderList();
    if (!document.hidden && location.hash === '#messages') connectStream(id);
    try {
      await refreshHistory(id);
      history.scrollTop = history.scrollHeight;
    } catch (error) {
      api.message(status, error.message, true);
    }
  }

  function connectStream(id) {
    if (stream) stream.close();
    stream = new EventSource('/api/v1/messages/' + encodeURIComponent(id) + '/stream');
    stream.addEventListener('chat', async (event) => {
      if (selected !== id) return;
      const data = JSON.parse(event.data);
      let changed = false;
      for (const item of data.messages) {
        if (JSON.stringify(loaded.get(item.id)) !== JSON.stringify(item)) changed = true;
        loaded.set(item.id, item);
      }
      if (changed) renderHistory();
      older.hidden = data.messages.length < 100;
      typingNote.textContent = data.typing ? 'The other participant is typing…' : '';
      if (!document.hidden && location.hash === '#messages' && data.messages.some((item) => !item.own && !item.readAt)) {
        await api.request('/api/v1/messages/' + id + '/read', { method: 'POST', csrf: true }).catch(() => {});
        await refreshList().catch(() => {});
      }
    });
  }

  function stopTyping(id) {
    clearTimeout(typingTimer);
    if (!id || !lastTyping) return;
    lastTyping = 0;
    api.request('/api/v1/messages/' + id + '/typing', {
      method: 'POST', csrf: true, body: JSON.stringify({ active: false }),
    }).catch(() => {});
  }

  form.elements.body.addEventListener('input', () => {
    if (!selected) return;
    if (!form.elements.body.value.trim()) return stopTyping(selected);
    if (Date.now() - lastTyping > 2000) {
      lastTyping = Date.now();
      api.request('/api/v1/messages/' + selected + '/typing', {
        method: 'POST', csrf: true, body: JSON.stringify({ active: true }),
      }).catch(() => {});
    }
    clearTimeout(typingTimer);
    typingTimer = setTimeout(() => stopTyping(selected), 2500);
  });
  form.elements.body.addEventListener('blur', () => stopTyping(selected));
  search.addEventListener('input', () => {
    clearTimeout(searchTimer);
    const version = ++searchVersion;
    const q = search.value.trim();
    searchResults.replaceChildren();
    searchResults.hidden = !q;
    if (!q || !selected) return;
    searchTimer = setTimeout(async () => {
      try {
        const { data } = await api.request('/api/v1/messages/' + selected + '?q=' + encodeURIComponent(q));
        if (version !== searchVersion) return;
        if (!data.length) searchResults.append(api.el('p', 'No matching messages.'));
        for (const item of data) searchResults.append(api.el('p', item.body + ' · ' + new Date(item.createdAt).toLocaleString()));
      } catch (error) {
        if (version === searchVersion) searchResults.append(api.el('p', error.message));
      }
    }, 300);
  });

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
      stopTyping(id);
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
    if (document.hidden || location.hash !== '#messages') {
      if (stream) { stream.close(); stream = null; }
      if (selected) stopTyping(selected);
    } else if (selected && !stream) connectStream(selected);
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
