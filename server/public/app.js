const map = L.map('map', {
  zoomControl: true,
  worldCopyJump: true
}).setView([34.4, 108.9], 4);

L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 12,
  attribution: '&copy; OpenStreetMap contributors'
}).addTo(map);

const socket = io();
const flights = new Map();
const markers = new Map();
const trails = new Map();

const socketStatus = document.getElementById('socketStatus');
const activeCount = document.getElementById('activeCount');
const highestAltitude = document.getElementById('highestAltitude');
const avgGroundspeed = document.getElementById('avgGroundspeed');
const flightList = document.getElementById('flightList');
const clock = document.getElementById('clock');
const simbriefResult = document.getElementById('simbriefResult');

function updateClock() {
  clock.textContent = new Date().toLocaleString();
}
setInterval(updateClock, 1000);
updateClock();

socket.on('connect', () => {
  socketStatus.textContent = '实时已连接';
  socketStatus.className = 'pill ok';
});

socket.on('disconnect', () => {
  socketStatus.textContent = '实时断开';
  socketStatus.className = 'pill bad';
});

socket.on('hello', data => {
  for (const flight of data.activeFlights || []) upsertFlight(flight);
});

socket.on('flight:update', flight => upsertFlight(flight));

socket.on('flight:remove', ({ id }) => {
  flights.delete(id);
  if (markers.has(id)) {
    map.removeLayer(markers.get(id));
    markers.delete(id);
  }
  if (trails.has(id)) {
    map.removeLayer(trails.get(id));
    trails.delete(id);
  }
  render();
});

async function loadActiveFlights() {
  const res = await fetch('/api/flights/active');
  const data = await res.json();
  for (const flight of data.flights || []) upsertFlight(flight);
}

function upsertFlight(flight) {
  flights.set(flight.id, flight);

  const icon = L.divIcon({
    className: 'aircraft-icon',
    html: `<div style="transform: rotate(${flight.heading || 0}deg); font-size:22px;">✈</div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14]
  });

  const latlng = [flight.lat, flight.lon];

  if (!markers.has(flight.id)) {
    const marker = L.marker(latlng, { icon }).addTo(map);
    marker.bindPopup('');
    markers.set(flight.id, marker);
  }

  const marker = markers.get(flight.id);
  marker.setLatLng(latlng);
  marker.setIcon(icon);
  marker.setPopupContent(popupHtml(flight));

  const trailLatLngs = (flight.trail || []).map(p => [p.lat, p.lon]);
  if (!trails.has(flight.id)) {
    const polyline = L.polyline(trailLatLngs, { weight: 2, opacity: 0.8 }).addTo(map);
    trails.set(flight.id, polyline);
  } else {
    trails.get(flight.id).setLatLngs(trailLatLngs);
  }

  render();
}

function popupHtml(flight) {
  return `
    <strong>${escapeHtml(flight.callsign)}</strong><br/>
    ${escapeHtml(flight.dep || '----')} → ${escapeHtml(flight.arr || '----')}<br/>
    ${Math.round(flight.altitude || 0)} ft · ${Math.round(flight.groundspeed || 0)} kt<br/>
    ${escapeHtml(flight.phase || '')}
  `;
}

function render() {
  const list = [...flights.values()].sort((a, b) => a.callsign.localeCompare(b.callsign));

  activeCount.textContent = list.length.toString();
  highestAltitude.textContent = Math.round(Math.max(0, ...list.map(f => f.altitude || 0))).toString();
  avgGroundspeed.textContent = list.length
    ? Math.round(list.reduce((sum, f) => sum + (f.groundspeed || 0), 0) / list.length).toString()
    : '0';

  flightList.innerHTML = list.length ? list.map(flightCard).join('') : '<p class="muted">暂无在线航班。启动 fake ACARS 客户端试试。</p>';
}

function flightCard(f) {
  return `
    <article class="flight-card">
      <header>
        <strong>${escapeHtml(f.callsign)}</strong>
        <span class="phase">${escapeHtml(f.phase || 'UNKNOWN')}</span>
      </header>
      <dl>
        <dt>航线</dt><dd>${escapeHtml(f.dep || '----')} → ${escapeHtml(f.arr || '----')}</dd>
        <dt>机型</dt><dd>${escapeHtml(f.aircraftType || 'UNK')}</dd>
        <dt>高度</dt><dd>${Math.round(f.altitude || 0)} ft</dd>
        <dt>地速</dt><dd>${Math.round(f.groundspeed || 0)} kt</dd>
        <dt>航向</dt><dd>${Math.round(f.heading || 0)}°</dd>
        <dt>更新</dt><dd>${new Date(f.updatedAt).toLocaleTimeString()}</dd>
      </dl>
    </article>
  `;
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

document.getElementById('fetchSimbrief').addEventListener('click', async () => {
  const value = document.getElementById('simbriefUser').value.trim();
  if (!value) return;

  simbriefResult.textContent = '正在请求 SimBrief...';

  const params = /^\d+$/.test(value)
    ? new URLSearchParams({ userid: value })
    : new URLSearchParams({ username: value });

  try {
    const res = await fetch(`/api/simbrief/latest?${params.toString()}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'SimBrief request failed.');

    const s = data.summary;
    simbriefResult.textContent =
`航班: ${s.flightNumber || s.callsign || 'N/A'}
航线: ${s.origin || '----'} → ${s.destination || '----'}
机型: ${s.aircraftType || 'N/A'}
巡航: ${s.cruiseAltitude || 'N/A'}
距离: ${s.distance || 'N/A'}
航路: ${s.route || 'N/A'}
Navlog 点数: ${(s.navlog || []).length}`;
  } catch (err) {
    simbriefResult.textContent = `导入失败：${err.message}`;
  }
});

document.getElementById('dispatchForm').addEventListener('submit', async e => {
  e.preventDefault();
  const form = new FormData(e.currentTarget);
  const payload = Object.fromEntries(form.entries());

  const res = await fetch('/api/dispatch/manual', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const data = await res.json();

  if (!res.ok) {
    alert(data.error || '创建签派失败');
    return;
  }

  alert(`已创建签派：${data.dispatch.callsign}`);
  e.currentTarget.reset();
});

loadActiveFlights().catch(err => console.error(err));
