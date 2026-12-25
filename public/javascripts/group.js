'use strict';

const group = document.getElementById('group');
const pickError = document.getElementById('pick-error');

document.addEventListener('submit', event => {
  const question = event.target.dataset.confirm;
  if (question && !confirm(question)) event.preventDefault();
});

for (const button of document.querySelectorAll('[data-copy]')) {
  const label = button.textContent;
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(button.dataset.copy);
      button.textContent = 'Copied!';
      setTimeout(() => { button.textContent = label; }, 2000);
    } catch {
      // The browser refused clipboard access, so let them copy it by hand.
      prompt('Copy this link:', button.dataset.copy);
    }
  });
}

document.querySelector('.pick-list').addEventListener('click', async event => {
  const button = event.target.closest('button');
  if (!button) return;
  const row = button.closest('li');
  const buttons = [...row.querySelectorAll('button')];
  // Pressing the current choice again clears it.
  const level = button.getAttribute('aria-pressed') === 'true' ? null : button.dataset.level;

  buttons.forEach(each => { each.disabled = true; });
  pickError.textContent = '';
  try {
    const response = await fetch(`/groups/${group.dataset.groupId}/picks/${row.dataset.artistId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ level }),
    });
    if (!response.ok) throw new Error((await response.json()).error);
    buttons.forEach(each => each.setAttribute('aria-pressed', String(each.dataset.level === level)));
    await refreshGroup();
  } catch (err) {
    pickError.textContent = err.message || 'That didn’t save. Please try again.';
  } finally {
    buttons.forEach(each => { each.disabled = false; });
    button.focus();
  }
});

/** Fetch the page again and swap in what friends may have changed: picks and members. */
async function refreshGroup() {
  const response = await fetch(location.href);
  if (!response.ok) return;
  const page = new DOMParser().parseFromString(await response.text(), 'text/html');
  for (const id of ['top-picks', 'members']) {
    const fresh = page.getElementById(id);
    if (fresh) document.getElementById(id).replaceWith(fresh);
  }
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) refreshGroup().catch(() => {});
});
