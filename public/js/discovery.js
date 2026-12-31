(() => {
  const form = document.querySelector('#worker-filters');
  const save = document.querySelector('#save-search');
  if (!form || !save) return;
  const list = document.querySelector('#saved-search-list');
  const message = document.querySelector('#saved-search-message');
  const key = 'truconnect.savedSearches';
  let searches = [];
  try { searches = JSON.parse(localStorage.getItem(key) || '[]'); } catch { searches = []; }
  if (!Array.isArray(searches)) searches = [];
  function persist() {
    try {
      localStorage.setItem(key, JSON.stringify(searches));
      return true;
    } catch {
      message.textContent = 'Your browser could not save this search.';
      message.hidden = false;
      return false;
    }
  }
  function render() {
    list.replaceChildren();
    for (const entry of searches) {
      const chip = document.createElement('span');
      chip.className = 'saved-search-chip';
      const link = document.createElement('a');
      link.href = '/workers.html?' + new URLSearchParams(entry.params);
      link.textContent = entry.name;
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = '×';
      remove.setAttribute('aria-label', 'Remove saved search ' + entry.name);
      remove.addEventListener('click', () => {
        searches = searches.filter((item) => item !== entry);
        persist();
        render();
      });
      chip.append(link, remove);
      list.append(chip);
    }
  }
  save.addEventListener('click', () => {
    const params = new URLSearchParams();
    for (const [name, value] of new FormData(form)) if (String(value).trim()) params.set(name, String(value).trim());
    params.set('sort', document.querySelector('#sort-workers').value);
    const name = window.prompt('Name this search', form.elements.q.value || form.elements.category.selectedOptions[0]?.textContent || 'Professional search');
    if (!name?.trim()) return;
    if (searches.length >= 20) {
      message.textContent = 'Remove a saved search before adding another.';
      message.hidden = false;
      return;
    }
    searches.push({ name: name.trim().slice(0, 80), params: params.toString() });
    if (!persist()) { searches.pop(); return; }
    message.textContent = 'Search saved in this browser.';
    message.hidden = false;
    render();
  });
  render();
})();
