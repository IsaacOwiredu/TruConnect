(() => {
  const api = window.TruConnectAPI;
  if (!api) return;

  const savedIds = new Set();
  let isCustomer = false;

  function setButton(button, saved) {
    button.textContent = saved ? '♥ Saved' : '♡ Save';
    button.setAttribute('aria-pressed', String(saved));
    button.classList.toggle('is-saved', saved);
  }

  async function toggle(workerId, button) {
    const wasSaved = savedIds.has(workerId);
    button.disabled = true;
    try {
      await api.request(`/api/v1/customer/favorites/${encodeURIComponent(workerId)}`, {
        method: wasSaved ? 'DELETE' : 'POST',
        csrf: true,
      });
      if (wasSaved) savedIds.delete(workerId);
      else savedIds.add(workerId);
      document.dispatchEvent(new CustomEvent('favorites:updated', { detail: savedIds.size }));
      setButton(button, !wasSaved);
      const card = button.closest('.worker-card');
      if (card?.closest('#customer-favorite-list') && wasSaved) card.remove();
      const list = document.querySelector('#customer-favorite-list');
      if (list && !list.children.length) {
        api.message(document.querySelector('#customer-favorite-message'), 'You have not saved any professionals yet. Browse the directory and tap Save on a profile you like.');
      }
    } catch (error) {
      const message = button.closest('.worker-card')?.querySelector('.favorite-error') || document.querySelector('#contact-status');
      if (message) api.message(message, error.message || 'Could not update saved professionals.', true);
    } finally {
      button.disabled = false;
    }
  }

  function addSaveButton(card, workerId) {
    if (!isCustomer || card.querySelector('.favorite-toggle')) return;
    const button = api.el('button', '♡ Save', 'button button-small button-outline favorite-toggle');
    button.type = 'button';
    button.setAttribute('aria-pressed', String(savedIds.has(workerId)));
    setButton(button, savedIds.has(workerId));
    button.addEventListener('click', () => toggle(workerId, button));
    const error = api.el('p', '', 'form-message favorite-error');
    error.hidden = true;
    const info = card.querySelector('.worker-info');
    if (info) info.append(button, error);
  }

  function decorateDirectory() {
    document.querySelectorAll('.worker-card').forEach((card) => {
      const link = card.querySelector('a[href*="worker-profile.html?id="]');
      if (!link) return;
      const workerId = new URL(link.href).searchParams.get('id');
      if (workerId) addSaveButton(card, workerId);
    });
  }

  function renderSavedProfessionals(workers) {
    const list = document.querySelector('#customer-favorite-list');
    const status = document.querySelector('#customer-favorite-message');
    if (!list || !status) return;
    list.replaceChildren();
    if (!workers.length) {
      api.message(status, 'You have not saved any professionals yet. Browse the directory and tap Save on a profile you like.');
      return;
    }
    status.hidden = true;
    workers.forEach((worker) => {
      savedIds.add(worker._id);
      const card = api.el('article', undefined, 'worker-card');
      const info = api.el('div', undefined, 'worker-info');
      const title = api.el('h2');
      const link = api.el('a', worker.fullName);
      link.href = `/worker-profile.html?id=${encodeURIComponent(worker._id)}`;
      title.append(link);
      info.append(title);
      const category = worker.categories?.[0]?.name || 'Service professional';
      const city = worker.location?.city || 'Ghana';
      info.append(api.el('p', `${category} · ${city}`, 'worker-trade'));
      const actions = api.el('div', undefined, 'favorite-card-actions');
      const view = api.el('a', 'View profile →', 'text-link');
      view.href = link.href;
      const remove = api.el('button', '♥ Saved', 'button button-small button-outline favorite-toggle is-saved');
      remove.type = 'button';
      remove.setAttribute('aria-pressed', 'true');
      remove.addEventListener('click', () => toggle(worker._id, remove));
      actions.append(view, remove);
      info.append(actions);
      const error = api.el('p', '', 'form-message favorite-error');
      error.hidden = true;
      info.append(error);
      card.append(info);
      list.append(card);
    });
  }

  async function initialize() {
    try {
      const { data: session } = await api.request('/api/v1/auth/me');
      isCustomer = session.user.role === 'customer';
      if (!isCustomer) return;
      const { data: savedWorkers } = await api.request('/api/v1/customer/favorites');
      savedWorkers.forEach((worker) => savedIds.add(worker._id));
      decorateDirectory();
      const profileId = new URLSearchParams(window.location.search).get('id');
      let profileButton = document.querySelector('#favorite-worker');
      const profileActions = document.querySelector('.profile-actions');
      if (!profileButton && profileActions && profileId) {
        profileButton = api.el('button', '♡ Save', 'button button-outline favorite-toggle');
        profileButton.id = 'favorite-worker';
        profileButton.type = 'button';
        profileButton.setAttribute('aria-pressed', 'false');
        profileActions.prepend(profileButton);
      }
      if (profileButton && profileId) {
        profileButton.hidden = false;
        setButton(profileButton, savedIds.has(profileId));
        profileButton.addEventListener('click', () => toggle(profileId, profileButton));
      }
      if (document.querySelector('#customer-favorite-list')) renderSavedProfessionals(savedWorkers);
    } catch (error) {
      const status = document.querySelector('#customer-favorite-message');
      if (status) api.message(status, error.message || 'Could not load saved professionals.', true);
    }
  }

  const grid = document.querySelector('#worker-grid, #home-featured-grid');
  if (grid) new MutationObserver(decorateDirectory).observe(grid, { childList: true, subtree: true });
  initialize();
})();
