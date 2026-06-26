/* Swiss Postcode Map – frontend logic */
(function () {
  'use strict';

  // ── Screens ───────────────────────────────────────────────────────────────
  const screenForm = document.getElementById('screen-form');
  const screenMap = document.getElementById('screen-map');

  function showScreen(name) {
    if (name === 'map') {
      screenForm.classList.add('hidden');
      screenMap.classList.remove('hidden');

      // Leaflet needs this when container becomes visible
      setTimeout(() => {
        map.invalidateSize();
      }, 50);
    } else {
      screenMap.classList.add('hidden');
      screenForm.classList.remove('hidden');
    }
  }

  // ── Map setup ──────────────────────────────────────────────────────────────
  const map = L.map('map', {
    center: [46.8, 8.3],
    zoom: 8,
    zoomControl: true,
    attributionControl: true,
  });

  L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
    attribution:
      '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors © <a href="https://carto.com/">CARTO</a>',
    subdomains: 'abcd',
    maxZoom: 19,
  }).addTo(map);

  const layers = {}; // postcode → CircleMarker

  // ── Helpers ────────────────────────────────────────────────────────────────
  function bubbleRadius(count) {
    return Math.max(8, Math.sqrt(count) * 7);
  }

  function bubbleColor(count) {
    if (count >= 20) return '#1e40af';
    if (count >= 10) return '#2563eb';
    if (count >= 5) return '#3b82f6';
    if (count >= 2) return '#60a5fa';
    return '#93c5fd';
  }

  function popupHtml(d) {
    return `<div class="popup-inner">
      <div class="popup-plz">${d.postcode}</div>
      <div class="popup-town">${d.municipality || 'Switzerland'}</div>
      <div class="popup-count">Submissions: <strong>${d.count.toLocaleString()}</strong></div>
    </div>`;
  }

  function upsertBubble(d, isNew) {
    if (!d || typeof d.lat !== 'number' || typeof d.lng !== 'number') {
      console.warn('Skipping invalid bubble:', d);
      return;
    }
    const r = bubbleRadius(d.count);
    const color = bubbleColor(d.count);

    if (layers[d.postcode]) {
      layers[d.postcode]
        .setRadius(r)
        .setStyle({ fillColor: color, color })
        .setPopupContent(popupHtml(d));
    } else {
      const marker = L.circleMarker([d.lat, d.lng], {
        radius: r,
        fillColor: color,
        color: color,
        weight: 1.5,
        opacity: 0.9,
        fillOpacity: 0.55,
        className: isNew ? 'bubble-new' : '',
      })
        .bindPopup(popupHtml(d), { className: 'ch-popup' })
        .addTo(map);

      layers[d.postcode] = marker;
    }
  }

  function updateStats(data) {
    const total = data.reduce((s, d) => s + d.count, 0);
    document.getElementById('stat-total').textContent = total.toLocaleString();
    document.getElementById('stat-unique').textContent = data.length.toLocaleString();
  }

  // ── Load map data ──────────────────────────────────────────────────────────
  async function loadSubmissions() {
    try {
      const res = await fetch('/api/submissions');
      const data = await res.json();

      data.forEach(d => upsertBubble(d, false));
      updateStats(data);
    } catch (e) {
      console.error('Failed to load submissions', e);
    }
  }

  // ── Check if user already submitted ────────────────────────────────────────
  async function checkSession() {
    try {
      const res = await fetch('/api/me');
      const data = await res.json();
      return data.submitted;
    } catch (e) {
      console.error('Failed to check session', e);
      return false;
    }
  }

  // ── Form handling ──────────────────────────────────────────────────────────
  const input = document.getElementById('postcode-input');
  const btn = document.getElementById('submit-btn');
  const hintEl = document.getElementById('hint-msg');

  function setHint(msg, type) {
    hintEl.textContent = msg;
    hintEl.className = 'hint ' + (type || '');
  }

  function resetHint() {
    setHint('4-digit Swiss PLZ (1000–9999)', '');
  }

  input.addEventListener('input', () => {
    input.value = input.value.replace(/\D/g, '').slice(0, 4);
    resetHint();
  });

  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') btn.click();
  });

  btn.addEventListener('click', async () => {
    const code = input.value.trim();

    if (!/^\d{4}$/.test(code)) {
      setHint('Please enter a 4-digit postcode.', 'error');
      input.focus();
      return;
    }

    btn.disabled = true;
    setHint('Submitting…', '');

    try {
      const res = await fetch('/api/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ postcode: code }),
      });

      const data = await res.json();
      console.log(data)

      if (res.status === 409 || data.already) {
        setHint(`You've already pinned ${code}. Thanks!`, 'warning');
        if (layers[code]) {
          map.flyTo(layers[code].getLatLng(), 12, { duration: 1 });
          layers[code].openPopup();
        }
      } else if (!res.ok) {
        setHint(data.error || 'Something went wrong.', 'error');
      } else {
        setHint(
          `📍 ${code} pinned! ${data.count} total submission${data.count !== 1 ? 's' : ''} there.`,
          'success'
        );

        const meta = data.meta;

        const lat = Number(meta?.lat);
        const lng = Number(meta?.lng);

        if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
          console.error('Bad coordinates received:', meta);

          setHint(`📍 ${code} saved, but map location is invalid`, 'warning');
          return;
        }

        const point = {
          postcode: code,
          count: Number(data.count) || 1,
          lat,
          lng,
          municipality: meta.municipality || 'Unknown'
        };

        upsertBubble(point, true);
        console.log(lat, lng)
        //map.flyTo([lat, lng], 12, { duration: 1.2 });

        setTimeout(() => layers[code]?.openPopup(), 1200);

        // refresh stats
        const all = await fetch('/api/submissions').then(r => r.json());
        updateStats(all);

        input.value = '';

        // 🔥 switch to map screen after first submission
        showScreen('map');
        await loadSubmissions();
      }
    } catch (e) {
      setHint('Network error. Please try again.', 'error');
    } finally {
      btn.disabled = false;
    }
  });

  // ── Boot ───────────────────────────────────────────────────────────────────
  (async function init() {
    const alreadySubmitted = await checkSession();

    if (alreadySubmitted) {
      showScreen('map');
      await loadSubmissions();
    } else {
      showScreen('form');
    }
  })();
})();
