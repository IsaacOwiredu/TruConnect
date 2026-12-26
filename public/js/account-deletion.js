(function enableAccountDeletion() {
  const form = document.querySelector('#delete-account-form');
  if (!form) return;

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!form.elements.confirm.checked) return;
    const button = form.querySelector('[type="submit"]');
    const status = form.querySelector('.form-message');
    button.disabled = true;
    status.hidden = true;
    try {
      await window.TruConnectAPI.request('/api/v1/auth/me', {
        method: 'DELETE',
        csrf: true,
        body: JSON.stringify({ password: form.elements.password.value }),
      });
      form.reset();
      window.location.assign('/login.html?account=deleted');
    } catch (error) {
      window.TruConnectAPI.message(status, error.message || 'Account deletion could not be completed. Please try again.', true);
    } finally {
      button.disabled = false;
    }
  });
}());
