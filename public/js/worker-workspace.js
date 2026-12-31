(() => {
  const form = document.querySelector('#worker-account-form');
  if (!form) return;
  const api = window.TruConnectAPI;
  const message = document.querySelector('#notification-message');
  const list = document.querySelector('#notification-list');
  const markRead = document.querySelector('#mark-read');
  const setStat = (id, value) => { document.getElementById(id).textContent = String(value); };
  document.addEventListener('bookings:loaded', ({ detail }) => {
    setStat('worker-stat-pending', detail.filter((item) => item.status === 'pending').length);
    setStat('worker-stat-accepted', detail.filter((item) => ['accepted', 'in_progress', 'awaiting_confirmation'].includes(item.status)).length);
  });

  async function notifications() {
    const { data } = await api.request('/api/v1/workers/me/notifications');
    setStat('worker-stat-notifications', data.filter((item) => !item.readAt).length);
    list.replaceChildren();
    markRead.disabled = !data.some((item) => !item.readAt);
    if (!data.length) {
      api.message(message, 'Your inbox is empty. Booking and verification updates will appear here.');
      return;
    }
    message.hidden = true;
    for (const item of data) {
      const card = api.el('article', undefined, 'customer-notification' + (item.readAt ? '' : ' unread'));
      const heading = api.el('div', undefined, 'review-card-heading');
      heading.append(api.el('strong', item.subject), api.el('small', item.readAt ? 'Read' : 'Unread'));
      card.append(heading, api.el('p', item.message), api.el('small', new Date(item.createdAt).toLocaleString()));
      list.append(card);
    }
  }
  markRead.addEventListener('click', async () => {
    markRead.disabled = true;
    try {
      await api.request('/api/v1/workers/me/notifications/read', { method: 'POST', csrf: true });
      await notifications();
    } catch (error) {
      api.message(message, error.message, true);
      markRead.disabled = false;
    }
  });
  notifications().catch((error) => api.message(message, error.message, true));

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
      const { data } = await api.request('/api/v1/workers/me/account', {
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

  const reviewList = document.querySelector('#worker-review-list');
  const reviewMessage = document.querySelector('#worker-review-message');
  api.request('/api/v1/workers/me').then(async ({ data: profile }) => {
    const { data } = await api.request('/api/v1/workers/' + profile._id + '/reviews');
    if (!data.length) {
      api.message(reviewMessage, 'No approved reviews yet.');
      return;
    }
    data.forEach((review) => {
      const card = api.el('article', undefined, 'review-card');
      const heading = api.el('div', undefined, 'review-card-heading');
      heading.append(api.el('strong', review.customer?.fullName || 'Customer'), api.el('span', '★ ' + review.rating + ' / 5', 'rating'));
      card.append(heading, api.el('p', review.body), api.el('small', new Date(review.createdAt).toLocaleDateString()));
      if (review.verifiedBooking) card.append(api.el('span', 'Verified booking', 'booking-status'));
      if (review.workerReply) card.append(api.el('p', 'Your response: ' + review.workerReply, 'review-reply'));
      const form = api.el('form', undefined, 'dash-form review-reply-form');
      form.hidden = true;
      const label = api.el('label', 'Public response');
      const reply = api.el('textarea');
      reply.required = true;
      reply.minLength = 3;
      reply.maxLength = 2000;
      reply.value = review.workerReply || '';
      label.append(reply);
      const submit = api.el('button', 'Save response', 'button button-small');
      submit.type = 'submit';
      const toggle = api.el('button', review.workerReply ? 'Edit response' : 'Respond', 'button button-small button-outline');
      toggle.type = 'button';
      toggle.addEventListener('click', () => { form.hidden = !form.hidden; });
      form.append(label, submit);
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        submit.disabled = true;
        try {
          const { data: result } = await api.request('/api/v1/workers/me/reviews/' + review._id + '/reply', {
            method: 'PUT', csrf: true, body: JSON.stringify({ reply: reply.value }),
          });
          review.workerReply = result.reply;
          card.querySelector('.review-reply')?.remove();
          const response = api.el('p', 'Your response: ' + result.reply, 'review-reply');
          card.insertBefore(response, toggle);
          toggle.textContent = 'Edit response';
          form.hidden = true;
          api.message(reviewMessage, 'Response saved.');
        } catch (error) {
          api.message(reviewMessage, error.message, true);
        } finally { submit.disabled = false; }
      });
      card.append(toggle, form);
      reviewList.append(card);
    });
  }).catch((error) => api.message(reviewMessage, error.message, true));

  const links = [...document.querySelectorAll('.dash-sidebar .dash-nav')];
  function navigation() {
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
  window.addEventListener('hashchange', navigation);
  navigation();
})();
