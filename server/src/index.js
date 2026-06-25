import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import http from 'http';
import { Server } from 'socket.io';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 8787);
const ACARS_API_KEY = process.env.ACARS_API_KEY || 'dev-secret-change-me';
const CORS_ORIGIN = process.env.CORS_ORIGIN || '*';
const INACTIVE_FLIGHT_TTL_SECONDS = Number(process.env.INACTIVE_FLIGHT_TTL_SECONDS || 180);

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: CORS_ORIGIN }
});

app.use(cors({ origin: CORS_ORIGIN }));
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, '..', 'public')));

const activeFlights = new Map();
const dispatches = new Map();

const dataDir = path.join(__dirname, '..', 'data');
const logFile = path.join(dataDir, 'acars-log.jsonl');
fs.mkdirSync(dataDir, { recursive: true });

function requireAcarsKey(req, res, next) {
  const headerKey = req.header('x-api-key');
  const auth = req.header('authorization') || '';
  const bearer = auth.toLowerCase().startsWith('bearer ') ? auth.slice(7) : null;
  const provided = headerKey || bearer;

  if (!provided || provided !== ACARS_API_KEY) {
    return res.status(401).json({ error: 'Invalid or missing ACARS API key.' });
  }
  next();
}

function toNumber(value, fallback = null) {
  if (value === undefined || value === null || value === '') return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function normalizePosition(body) {
  const callsign = String(body.callsign || body.flightNumber || '').trim().toUpperCase();
  if (!callsign) throw new Error('callsign is required');

  const lat = toNumber(body.lat ?? body.latitude);
  const lon = toNumber(body.lon ?? body.longitude);
  if (lat === null || lon === null) throw new Error('lat/lon are required');
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) throw new Error('lat/lon out of range');

  const altitude = Math.max(0, toNumber(body.altitude, 0));
  const groundspeed = Math.max(0, toNumber(body.groundspeed ?? body.groundSpeed, 0));
  const verticalSpeed = toNumber(body.verticalSpeed ?? body.vs, 0);
  const heading = ((toNumber(body.heading, 0) % 360) + 360) % 360;
  const onGround = Boolean(body.onGround);

  return {
    id: callsign,
    callsign,
    pilotId: String(body.pilotId || body.userId || 'local-pilot'),
    aircraftType: String(body.aircraftType || body.type || 'UNK'),
    flightNumber: String(body.flightNumber || callsign),
    dep: String(body.dep || body.origin || '').toUpperCase(),
    arr: String(body.arr || body.destination || '').toUpperCase(),
    route: String(body.route || ''),
    lat,
    lon,
    altitude,
    groundspeed,
    verticalSpeed,
    heading,
    onGround,
    phase: body.phase || inferPhase({ altitude, groundspeed, verticalSpeed, onGround }),
    source: String(body.source || 'acars'),
    simTime: body.simTime || null,
    updatedAt: new Date().toISOString()
  };
}

function inferPhase({ altitude, groundspeed, verticalSpeed, onGround }) {
  if (onGround && groundspeed < 5) return 'PARKED';
  if (onGround && groundspeed >= 5) return 'TAXI';
  if (!onGround && altitude < 1500 && verticalSpeed > 300) return 'TAKEOFF';
  if (!onGround && verticalSpeed > 700) return 'CLIMB';
  if (!onGround && verticalSpeed < -700) return 'DESCENT';
  if (!onGround && altitude < 3000 && groundspeed < 180) return 'APPROACH';
  if (!onGround) return 'CRUISE';
  return 'UNKNOWN';
}

function publicFlight(flight) {
  return {
    ...flight,
    trail: (flight.trail || []).slice(-120)
  };
}

function cleanupInactiveFlights() {
  const now = Date.now();
  const ttl = INACTIVE_FLIGHT_TTL_SECONDS * 1000;

  for (const [id, flight] of activeFlights) {
    const age = now - new Date(flight.updatedAt).getTime();
    if (age > ttl) {
      activeFlights.delete(id);
      io.emit('flight:remove', { id });
    }
  }
}

setInterval(cleanupInactiveFlights, 15_000);

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'skybridge-server',
    activeFlights: activeFlights.size,
    time: new Date().toISOString()
  });
});

app.get('/api/flights/active', (_req, res) => {
  res.json({
    flights: [...activeFlights.values()].map(publicFlight)
  });
});

app.post('/api/acars/position', requireAcarsKey, (req, res) => {
  try {
    const position = normalizePosition(req.body);
    const previous = activeFlights.get(position.id);
    const trail = previous?.trail || [];

    trail.push({
      lat: position.lat,
      lon: position.lon,
      altitude: position.altitude,
      groundspeed: position.groundspeed,
      heading: position.heading,
      at: position.updatedAt
    });

    const merged = {
      ...previous,
      ...position,
      trail: trail.slice(-240)
    };

    activeFlights.set(position.id, merged);

    fs.appendFile(
      logFile,
      JSON.stringify({ type: 'position', payload: position }) + '\n',
      err => {
        if (err) console.error('Failed to write ACARS log:', err.message);
      }
    );

    const payload = publicFlight(merged);
    io.emit('flight:update', payload);
    res.status(202).json({ ok: true, flight: payload });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/dispatch/manual', (req, res) => {
  const id = String(req.body.id || `${req.body.callsign || 'FLT'}-${Date.now()}`).toUpperCase();
  const dispatch = {
    id,
    callsign: String(req.body.callsign || id).toUpperCase(),
    dep: String(req.body.dep || req.body.origin || '').toUpperCase(),
    arr: String(req.body.arr || req.body.destination || '').toUpperCase(),
    aircraftType: String(req.body.aircraftType || req.body.type || 'B738').toUpperCase(),
    route: String(req.body.route || ''),
    altitude: String(req.body.altitude || ''),
    createdAt: new Date().toISOString()
  };
  dispatches.set(id, dispatch);
  io.emit('dispatch:update', dispatch);
  res.status(201).json({ ok: true, dispatch });
});

app.get('/api/dispatches', (_req, res) => {
  res.json({ dispatches: [...dispatches.values()] });
});

app.get('/api/simbrief/latest', async (req, res) => {
  try {
    const username = String(req.query.username || '').trim();
    const userid = String(req.query.userid || '').trim();

    if (!username && !userid) {
      return res.status(400).json({ error: 'Provide username or userid.' });
    }

    const url = new URL('https://www.simbrief.com/api/xml.fetcher.php');
    if (userid) url.searchParams.set('userid', userid);
    if (username) url.searchParams.set('username', username);
    url.searchParams.set('json', '1');

    const response = await fetch(url, {
      headers: { 'user-agent': 'SkybridgeMSFS/0.1' }
    });

    const text = await response.text();
    if (!response.ok) {
      return res.status(response.status).json({
        error: 'SimBrief request failed.',
        status: response.status,
        detail: text.slice(0, 500)
      });
    }

    const ofp = JSON.parse(text);
    const summary = simplifySimbrief(ofp);
    res.json({ ok: true, summary, raw: ofp });
  } catch (err) {
    res.status(502).json({ error: 'Failed to fetch SimBrief OFP.', detail: err.message });
  }
});

function simplifySimbrief(ofp) {
  const general = ofp.general || {};
  const origin = ofp.origin || {};
  const destination = ofp.destination || {};
  const aircraft = ofp.aircraft || {};
  const atc = ofp.atc || {};
  const navlog = Array.isArray(ofp.navlog?.fix) ? ofp.navlog.fix : [];

  return {
    flightNumber: general.flight_number || atc.callsign || '',
    callsign: atc.callsign || general.icao_airline || '',
    origin: origin.icao_code || origin.iata_code || '',
    destination: destination.icao_code || destination.iata_code || '',
    aircraftType: aircraft.icaocode || aircraft.name || '',
    route: general.route || atc.route || '',
    cruiseAltitude: general.initial_altitude || atc.initial_altitude || '',
    distance: general.route_distance || '',
    ete: general.est_time_enroute || '',
    fuelPlan: {
      blockFuel: ofp.fuel?.plan_ramp || '',
      tripFuel: ofp.fuel?.enroute_burn || '',
      reserveFuel: ofp.fuel?.reserve || ''
    },
    navlog: navlog.slice(0, 80).map(fix => ({
      ident: fix.ident,
      name: fix.name,
      type: fix.type,
      lat: Number(fix.pos_lat),
      lon: Number(fix.pos_long),
      via: fix.via_airway,
      altitude: fix.altitude_feet
    })).filter(fix => Number.isFinite(fix.lat) && Number.isFinite(fix.lon))
  };
}

io.on('connection', socket => {
  socket.emit('hello', {
    message: 'Connected to Skybridge realtime service.',
    activeFlights: [...activeFlights.values()].map(publicFlight)
  });
});

server.listen(PORT, () => {
  console.log(`Skybridge server listening on http://localhost:${PORT}`);
  console.log(`ACARS key: ${ACARS_API_KEY}`);
});
