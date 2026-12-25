'use strict';

(() => {
  const POLL_MS = 4000;
  const chat = document.getElementById('chat');
  const url = `/groups/${chat.dataset.groupId}/messages`;
  const list = chat.querySelector('.messages');
  const earlierButton = chat.querySelector('.earlier');
  const form = chat.querySelector('form');
  const input = form.querySelector('textarea');
  const status = chat.querySelector('.chat-status');
  const timeFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

  let latest = { messages: [], earlier: false };
  let older = []; // Pages loaded with "Show earlier messages".
  let hasEarlier = false;
  let shown = '';
  let refreshing = null;

  async function request(path, options = {}) {
    const response = await fetch(path, {
      ...options,
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    });
    const data = response.status === 204 ? null : await response.json();
    if (!response.ok) throw Object.assign(new Error(data.error), { status: response.status });
    return data;
  }

  function renderMessage(message) {
    const item = document.createElement('li');
    item.classList.toggle('mine', message.mine);
    const meta = document.createElement('div');
    meta.className = 'message-meta';
    meta.textContent = `${message.mine ? 'You' : message.name} · ${timeFormat.format(new Date(message.sentAt))}`;
    const body = document.createElement('p');
    body.textContent = message.body; // Never HTML: messages come from other people.
    item.append(meta, body);
    if (message.canDelete) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'quiet-button';
      button.textContent = 'Delete';
      button.addEventListener('click', () => deleteMessage(message.id));
      meta.append(' ', button);
    }
    return item;
  }

  function render() {
    const messages = [...older, ...latest.messages];
    const state = JSON.stringify([messages, hasEarlier]);
    if (state === shown) return;
    shown = state;
    const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
    const fromBottom = list.scrollHeight - list.scrollTop;
    list.replaceChildren(...messages.map(renderMessage));
    earlierButton.hidden = !hasEarlier;
    // Follow new messages, unless the reader has scrolled up.
    list.scrollTop = atBottom ? list.scrollHeight : list.scrollHeight - fromBottom;
    status.textContent = messages.length ? '' : 'No messages yet. Say hi!';
  }

  async function load() {
    const next = await request(url);
    if (!older.length) {
      hasEarlier = next.earlier;
    } else if (next.messages.length) {
      // Messages that slid off the latest page join the older ones.
      const first = BigInt(next.messages[0].id);
      const lastOlder = BigInt(older.at(-1).id);
      older = older.filter(message => BigInt(message.id) < first);
      older.push(...latest.messages.filter(message =>
        BigInt(message.id) > lastOlder && BigInt(message.id) < first));
    }
    latest = next;
    render();
  }

  /** One refresh at a time, so a slow answer can't overwrite a newer one. */
  async function refresh() {
    while (refreshing) await refreshing;
    refreshing = load().catch(err => {
      status.textContent = err.status === 404 ? err.message : 'Can’t reach the chat. Trying again…';
      shown = '';
    }).finally(() => { refreshing = null; });
    await refreshing;
  }

  async function deleteMessage(id) {
    if (!confirm('Delete this message for everyone?')) return;
    try {
      await request(`${url}/${id}`, { method: 'DELETE' });
      older = older.filter(message => message.id !== id);
      await refresh();
    } catch (err) {
      status.textContent = err.message;
    }
  }

  earlierButton.addEventListener('click', async () => {
    const [first] = [...older, ...latest.messages];
    earlierButton.disabled = true;
    try {
      const page = await request(`${url}?before=${first.id}`);
      older = [...page.messages, ...older];
      hasEarlier = page.earlier;
      render();
    } catch (err) {
      status.textContent = err.message;
    } finally {
      earlierButton.disabled = false;
    }
  });

  form.addEventListener('submit', async event => {
    event.preventDefault();
    const button = form.querySelector('button');
    if (!input.value.trim() || button.disabled) return;
    button.disabled = true;
    try {
      await request(url, { method: 'POST', body: JSON.stringify({ body: input.value }) });
      input.value = '';
      list.scrollTop = list.scrollHeight;
      await refresh();
    } catch (err) {
      status.textContent = err.message || 'That didn’t send. Please try again.';
    } finally {
      button.disabled = false;
    }
  });

  input.addEventListener('keydown', event => {
    // isComposing: Enter is picking a word in an input method, not sending.
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      form.requestSubmit();
    }
  });

  setInterval(() => { if (!document.hidden) refresh(); }, POLL_MS);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  refresh();
})();
