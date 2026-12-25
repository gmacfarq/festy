'use strict';

document.addEventListener('DOMContentLoaded', function () {
  const festivalContainer = document.querySelector('.festival-artist-container');
  const playlistContainer = document.querySelector('.playlist-artist-container');
  const addAllButton = document.getElementById('add-all');
  const removeAllButton = document.getElementById('remove-all');
  const submitButton = document.getElementById('submit-playlist');
  const loader = document.getElementById('generating-loader');
  const result = document.getElementById('playlist-result');

  submitButton.addEventListener('click', createPlaylist);

  async function createPlaylist() {
    const artists = Array.from(playlistContainer.querySelectorAll('.artist'), div => ({
      id: Number(div.dataset.artistId),
      count: Number(div.querySelector('.track-count').value),
    }));
    if (artists.length === 0) {
      showResult('Add at least one artist to the playlist.');
      return;
    }

    showResult('');
    setLoading(true);
    try {
      const response = await fetch(`/festivals/${submitButton.dataset.festivalId}/playlists`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ artists }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      showPlaylist(data);
    } catch (err) {
      showResult(err.message || 'Something went wrong. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  function setLoading(loading) {
    loader.style.display = loading ? 'flex' : 'none';
    submitButton.style.display = loading ? 'none' : '';
  }

  function showResult(...content) {
    result.replaceChildren(...content);
  }

  function showPlaylist({ id, url, trackCount, missing }) {
    const link = document.createElement('a');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener';
    link.textContent = 'Open it in Spotify';
    const notFound = missing.length ? ` No songs found for: ${missing.join(', ')}.` : '';
    const publish = document.createElement('button');
    publish.type = 'button';
    publish.className = 'playlist-button';
    publish.textContent = 'Show it on the festival page';
    publish.addEventListener('click', () => publishPlaylist(id, publish));
    showResult(`Your playlist is ready with ${trackCount} songs. `, link, `.${notFound}`,
      document.createElement('br'), publish);
  }

  async function publishPlaylist(playlistId, button) {
    button.disabled = true;
    try {
      const response = await fetch(`/festivals/${submitButton.dataset.festivalId}/playlist`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ playlistId }),
      });
      if (!response.ok) throw new Error((await response.json()).error);
      button.textContent = 'Now on the festival page';
    } catch (err) {
      button.disabled = false;
      button.textContent = `${err.message || 'Something went wrong.'} Try again?`;
    }
  }

  // Function to handle scroll over artist div
  function handleArtistScroll(scrollEvent, artistDiv) {
    scrollEvent.preventDefault();
    const trackCountInput = artistDiv.querySelector('.track-count');

    if (trackCountInput) {
      let currentValue = parseInt(trackCountInput.value, 10) || 1;

      const change = scrollEvent.deltaY < 0 ? 1 : -1; // Scrolling up adds a track
      trackCountInput.value = Math.max(1, Math.min(currentValue + change, 10));
    }
  }
  // Function to add a track count input to an artist div
  function addTrackCountInput(artistDiv) {
    const multipleTrackCountInput = document.getElementById('track-count-multiple').value;

    const trackCountInput = document.createElement('input');
    trackCountInput.type = 'number';
    trackCountInput.className = 'track-count';
    trackCountInput.value = multipleTrackCountInput === 'random' ?
        Math.floor(Math.random() * 10) + 1 : multipleTrackCountInput;
    trackCountInput.min = '1';
    trackCountInput.max = '10';

    trackCountInput.addEventListener('input', function () {
      // Remove any non-digit characters
      this.value = this.value.replace(/\D/g, '');
    });

    trackCountInput.addEventListener('change', function () {
      const value = parseInt(this.value, 10) || 1;
      this.value = Math.max(1, Math.min(value, 10));
    });

    // Event listener for the wheel event on the track count input
    trackCountInput.addEventListener('wheel', function (scrollEvent) {
      handleArtistScroll(scrollEvent, artistDiv);
    }, { passive: false });

    artistDiv.appendChild(trackCountInput);
  }

  // Function to remove a track count input from an artist div
  function removeTrackCountInput(artistDiv) {
    const trackCountInput = artistDiv.querySelector('.track-count');
    if (trackCountInput) {
      artistDiv.removeChild(trackCountInput);
    }
  }




  // Function to move an artist to the playlist container
  festivalContainer.addEventListener('click', function (event) {
    if (event.target.classList.contains('artist')) {
      playlistContainer.appendChild(event.target);
      addTrackCountInput(event.target);
    }
  });

  // Function to move an artist back to the festival container
  playlistContainer.addEventListener('click', function (event) {
    if (event.target.classList.contains('artist')) {
      festivalContainer.prepend(event.target);
      removeTrackCountInput(event.target);
    }
  });

  // Function to move all artists to the playlist container
  addAllButton.addEventListener('click', function () {
    const allArtists = Array.from(festivalContainer.getElementsByClassName('artist'));
    allArtists.forEach(artist => {
      playlistContainer.appendChild(artist);
      addTrackCountInput(artist);
    });
  });

  // Function to move all artists back to the festival container
  removeAllButton.addEventListener('click', function () {
    const allArtists = Array.from(playlistContainer.getElementsByClassName('artist'));
    allArtists.forEach(artist => {
      removeTrackCountInput(artist);
      festivalContainer.appendChild(artist);
    });
  });
});
