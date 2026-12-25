'use strict';

document.addEventListener('DOMContentLoaded', function () {
  for (const button of document.querySelectorAll('.delete-button')) {
    button.addEventListener('click', async function () {
      if (!confirm('Are you sure you want to delete?')) return;
      button.disabled = true;
      try {
        const response = await fetch(`/playlists/${button.dataset.playlistId}`, {
          method: 'DELETE',
          headers: { Accept: 'application/json' },
        });
        if (!response.ok) throw new Error((await response.json()).error);
        button.closest('.playlist').remove();
      } catch (err) {
        alert(err.message || 'Something went wrong. Please try again.');
        button.disabled = false;
      }
    });
  }
});
