(() => {
  const api = window.TruConnectAPI;
  const form = document.querySelector('#customer-account-form');
  if (!form) return;
  const message = document.querySelector('#notification-message');
  const list = document.querySelector('#notification-list');
  const setStat = (id, value) => { document.getElementById(id).textContent = String(value); };

  document.addEventListener('bookings:loaded', ({ detail }) => {
    setStat('stat-bookings', detail.filter((item) => ['pending', 'accepted', 'in_progress', 'awaiting_confirmation', 'disputed'].includes(item.status)).length);
  });
  api.request('/api/v1/customer/favorites').then(({ data }) => setStat('stat-saved', data.length)).catch(() => {});
  document.addEventListener('favorites:updated', ({ detail }) => setStat('stat-saved', detail));
  api.request('/api/v1/customer/reviews').then(({ data }) => setStat('stat-reviews', data.length)).catch(() => {});

  async function loadNotifications() {
    const { data } = await api.request('/api/v1/customer/notifications');
    setStat('stat-notifications', data.filter((item) => !item.readAt).length);
    list.replaceChildren();
    message.hidden = true;
    document.querySelector('#mark-read').disabled = !data.some((item) => !item.readAt);
    if (!data.length) {
      api.message(message, 'Your inbox is empty. Booking updates will appear here.');
      return;
    }
    for (const item of data) {
      const card = api.el('article', undefined, 'customer-notification' + (item.readAt ? '' : ' unread'));
      const heading = api.el('div', undefined, 'review-card-heading');
      heading.append(api.el('strong', item.subject), api.el('small', item.readAt ? 'Read' : 'Unread'));
      card.append(heading, api.el('p', item.message), api.el('small', new Date(item.createdAt).toLocaleString()));
      list.append(card);
    }
  }
  document.querySelector('#mark-read').addEventListener('click', async (event) => {
    event.currentTarget.disabled = true;
    try {
      await api.request('/api/v1/customer/notifications/read', { method: 'POST', csrf: true });
      await loadNotifications();
    } catch (error) {
      api.message(message, error.message, true);
      document.querySelector('#mark-read').disabled = false;
    }
  });
  loadNotifications().catch((error) => api.message(message, error.message, true));

  api.request('/api/v1/auth/me').then(({ data }) => {
    form.elements.fullName.value = data.user.fullName;
    form.elements.email.value = data.user.email;
  }).catch(() => {});
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = form.querySelector('button');
    const status = form.querySelector('.form-message');
    button.disabled = true;
    try {
      const { data } = await api.request('/api/v1/customer/profile', {
        method: 'PATCH', csrf: true, body: JSON.stringify({ fullName: form.elements.fullName.value }),
      });
      document.querySelector('#dashboard-display-name').textContent = data.fullName;
      document.querySelector('#dashboard-greeting').textContent = 'Welcome back, ' + data.fullName.split(' ')[0];
      api.message(status, 'Account details saved.');
    } catch (error) {
      api.message(status, error.message, true);
    } finally {
      button.disabled = false;
    }
  });

  const links = [...document.querySelectorAll('.dash-sidebar .dash-nav')];
  function updateNavigation() {
    const hash = location.hash || '#overview';
    links.forEach((link) => {
      const active = link.getAttribute('href') === hash;
      link.classList.toggle('active', active);
      if (active) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    });
  }
  links.forEach((link) => link.addEventListener('click', () => {
    document.querySelector('.dash-sidebar').classList.remove('open');
    document.querySelector('.dash-menu').setAttribute('aria-expanded', 'false');
  }));
  window.addEventListener('hashchange', updateNavigation);
  updateNavigation();
})();
