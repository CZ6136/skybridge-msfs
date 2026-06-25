import type { SimbriefSummary } from './types.js';

interface SimbriefFetchOptions {
  username?: string;
  userid?: string;
}

type AnyRecord = Record<string, any>;

export async function fetchLatestSimbrief(options: SimbriefFetchOptions): Promise<{ summary: SimbriefSummary; raw: unknown }> {
  const username = options.username?.trim();
  const userid = options.userid?.trim();

  if (!username && !userid) {
    throw new Error('Provide username or userid.');
  }

  const url = new URL('https://www.simbrief.com/api/xml.fetcher.php');
  if (userid) url.searchParams.set('userid', userid);
  if (username) url.searchParams.set('username', username);
  url.searchParams.set('json', '1');

  const response = await fetch(url, {
    headers: { 'user-agent': 'Skybridge-MSFS-Dispatch/0.4.1' }
  });

  const text = await response.text();
  if (!response.ok) {
    throw new Error(`SimBrief request failed: HTTP ${response.status} ${text.slice(0, 300)}`);
  }

  const raw = JSON.parse(text);
  return { summary: simplifySimbrief(raw), raw };
}

function simplifySimbrief(ofp: AnyRecord): SimbriefSummary {
  const general = record(ofp.general);
  const origin = record(ofp.origin);
  const destination = record(ofp.destination);
  const aircraft = record(ofp.aircraft);
  const atc = record(ofp.atc);
  const fuel = record(ofp.fuel);
  const weights = record(ofp.weights);
  const params = record(ofp.params || ofp.api_params || ofp.apiParams);
  const text = record(ofp.text);
  const times = record(ofp.times);
  const navlogContainer = record(ofp.navlog);
  const navlog = arrayify(navlogContainer.fix || navlogContainer.fixes || navlogContainer.navlog || ofp.navlog);
  const unit = normalizeWeightUnit(first(params.units, params.weight_units, fuel.units, weights.units, general.units));

  const planHtml = stringValue(first(text.plan_html, text.ofp_html));
  const planText = stringValue(first(text.plan_text, text.plan, text.ofp_text, text.ofp)) || stripHtmlToText(planHtml);
  const imageLinks = extractImageLinks(planHtml);

  return {
    flightNumber: stringValue(first(general.flight_number, atc.callsign, general.callsign)),
    callsign: stringValue(first(atc.callsign, general.callsign, general.icao_airline, general.flight_number)),
    origin: stringValue(first(origin.icao_code, origin.icao, origin.iata_code)),
    destination: stringValue(first(destination.icao_code, destination.icao, destination.iata_code)),
    aircraftType: stringValue(first(aircraft.icaocode, aircraft.icao_code, aircraft.icao, aircraft.type, aircraft.name)),
    route: stringValue(first(general.route, atc.route, ofp.route)),
    cruiseAltitude: stringValue(first(general.initial_altitude, atc.initial_altitude, general.cruise_altitude, ofp.cruise_altitude)),
    distance: stringValue(first(general.route_distance, general.distance, ofp.distance)),
    ete: stringValue(first(general.est_time_enroute, general.ete, ofp.ete)),
    scheduledDepartureAt: parseSimbriefTime(first(times.sched_out, times.est_out, times.orig_out, times.departure, times.etd, general.departure_time, general.scheduled_departure, ofp.etd)),
    scheduledArrivalAt: parseSimbriefTime(first(times.sched_in, times.est_in, times.dest_in, times.arrival, times.eta, general.arrival_time, general.scheduled_arrival, ofp.eta)),
    fuelPlan: {
      blockFuel: toKg(first(fuel.plan_ramp, fuel.ramp, fuel.block, fuel.block_fuel, fuel.required), unit),
      tripFuel: toKg(first(fuel.enroute_burn, fuel.trip, fuel.trip_fuel, fuel.burn), unit),
      reserveFuel: toKg(first(fuel.reserve, fuel.final_reserve, fuel.final_reserve_fuel, fuel.finres), unit),
      alternateFuel: toKg(first(fuel.alternate_burn, fuel.alternate, fuel.alt_fuel), unit),
      taxiFuel: toKg(first(fuel.taxi, fuel.taxi_fuel), unit),
      contingencyFuel: toKg(first(fuel.contingency, fuel.contingency_fuel, fuel.contfuel), unit),
      takeoffFuel: toKg(first(fuel.plan_takeoff, fuel.takeoff, fuel.takeoff_fuel), unit),
      landingFuel: toKg(first(fuel.plan_landing, fuel.landing, fuel.landing_fuel), unit),
      unit: unit || 'unknown'
    },
    weights: {
      passengerCount: intValue(first(weights.pax_count, weights.passenger_count, weights.pax, params.pax, params.passengers)),
      cargoKg: toKg(first(weights.cargo, weights.cargo_weight, params.cargo), unit),
      payloadKg: toKg(first(weights.payload, weights.est_payload, weights.payld, params.payload), unit),
      zfwKg: toKg(first(weights.est_zfw, weights.zfw, weights.zero_fuel_weight, weights.plan_zfw), unit),
      oewKg: toKg(first(weights.oew, weights.dow, weights.est_oew, aircraft.oew), unit),
      towKg: toKg(first(weights.est_tow, weights.tow, weights.takeoff_weight, weights.plan_tow), unit),
      landingWeightKg: toKg(first(weights.est_ldw, weights.ldw, weights.landing_weight, weights.plan_ldw), unit),
      unit: unit || 'unknown'
    },
    ofp: {
      text: planText,
      html: planHtml,
      pdfUrl: normalizeExternalUrl(stringValue(first(ofp.files?.pdf, ofp.links?.pdf, ofp.pdf, text.plan_pdf, text.pdf))),
      imageLinks,
      format: stringValue(first(params.ofp_layout, params.ofp_format, general.ofp_layout, general.ofp_format))
    },
    navlog: navlog.slice(0, 240).map((fix: AnyRecord) => ({
      ident: stringValue(first(fix.ident, fix.name, fix.waypoint, fix.fix)),
      name: stringValue(fix.name),
      type: stringValue(fix.type),
      lat: stringValue(first(fix.pos_lat, fix.lat, fix.latitude)),
      lon: stringValue(first(fix.pos_long, fix.pos_lon, fix.lon, fix.longitude)),
      airway: stringValue(first(fix.via_airway, fix.airway)),
      flightLevel: stringValue(first(fix.altitude, fix.fl, fix.flight_level, fix.altitude_feet)),
      windDirDeg: numberValue(first(fix.wind_dir, fix.wind_direction, fix.winddir)),
      windSpeedKt: numberValue(first(fix.wind_spd, fix.wind_speed, fix.wind, fix.windspd)),
      oatC: numberValue(first(fix.oat, fix.temp, fix.temperature)),
      gsKt: numberValue(first(fix.gs, fix.groundspeed)),
      moraFt: numberValue(first(fix.mora, fix.mea))
    })).filter((fix: AnyRecord) => fix.ident)
  };
}


function parseSimbriefTime(value: unknown): string | undefined {
  const raw = stringValue(value);
  if (!raw) return undefined;
  if (/^\d{10}$/.test(raw)) return new Date(Number(raw) * 1000).toISOString();
  if (/^\d{13}$/.test(raw)) return new Date(Number(raw)).toISOString();
  const direct = new Date(raw);
  if (Number.isFinite(direct.getTime())) return direct.toISOString();

  // Common SimBrief text fragments sometimes expose DDHHMMZ or HHMMZ.
  const now = new Date();
  const ddhhmm = raw.match(/^(\d{2})(\d{2})(\d{2})Z?$/i);
  if (ddhhmm) {
    const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), Number(ddhhmm[1]), Number(ddhhmm[2]), Number(ddhhmm[3]), 0));
    if (Number.isFinite(date.getTime())) return date.toISOString();
  }
  const hhmm = raw.match(/^(\d{2})(\d{2})Z?$/i);
  if (hhmm) {
    const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), Number(hhmm[1]), Number(hhmm[2]), 0));
    if (Number.isFinite(date.getTime())) return date.toISOString();
  }
  return undefined;
}

function arrayify(value: unknown): AnyRecord[] {
  if (Array.isArray(value)) return value as AnyRecord[];
  if (value && typeof value === 'object') return [value as AnyRecord];
  return [];
}

function extractImageLinks(html: string): string[] {
  if (!html) return [];
  const links = new Set<string>();
  const pattern = /<img[^>]+src=["']([^"']+)["']/gi;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(html))) {
    const normalized = normalizeExternalUrl(match[1]);
    if (normalized) links.add(normalized);
  }
  return Array.from(links).slice(0, 12);
}

function normalizeExternalUrl(url: string): string {
  const value = String(url || '').trim();
  if (!value) return '';
  if (/^https?:\/\//i.test(value)) return value;
  if (value.startsWith('//')) return `https:${value}`;
  if (value.startsWith('/')) return `https://www.simbrief.com${value}`;
  return `https://www.simbrief.com/${value.replace(/^\.\//, '')}`;
}

function record(value: unknown): AnyRecord {
  return value && typeof value === 'object' ? value as AnyRecord : {};
}

function first(...values: any[]): any {
  return values.find(value => value !== undefined && value !== null && value !== '');
}

function stringValue(value: unknown): string {
  if (value === undefined || value === null) return '';
  return String(value).trim();
}

function numberValue(value: unknown): number | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const numeric = Number(String(value).replace(/[^0-9.\-]/g, ''));
  return Number.isFinite(numeric) ? numeric : undefined;
}

function intValue(value: unknown): number | undefined {
  const numeric = numberValue(value);
  return numeric === undefined ? undefined : Math.round(numeric);
}

function normalizeWeightUnit(value: unknown): 'kg' | 'lb' | '' {
  const text = String(value || '').toLowerCase();
  if (text.includes('kg')) return 'kg';
  if (text.includes('lb') || text.includes('lbs')) return 'lb';
  return '';
}

function toKg(value: unknown, unit: 'kg' | 'lb' | ''): number | undefined {
  const numeric = numberValue(value);
  if (numeric === undefined) return undefined;
  if (unit === 'lb') return Math.round(numeric * 0.45359237);
  return Math.round(numeric);
}

function stripHtmlToText(html: string): string {
  if (!html) return '';
  return html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<\s*br\s*\/?\s*>/gi, '\n')
    .replace(/<\s*\/\s*(p|div|h\d|tr|table|section|tbody|thead|ul|ol|li)\s*>/gi, '\n')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
