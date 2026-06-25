import type { SimbriefSummary } from './types.js';

export interface AirportBrief {
  icao: string;
  name?: string;
  lat?: number;
  lon?: number;
  elevationFt?: number;
}

export interface WeatherBrief {
  icao: string;
  metar?: string | null;
  taf?: string | null;
  observationTime?: string | null;
  forecastTime?: string | null;
  source: string;
  error?: string;
}

export interface WeatherMapBrief {
  title: string;
  source: string;
  url: string;
  kind: 'sigwx' | 'gfa' | 'wind' | 'external';
  note?: string;
}

export interface EnrouteWindBrief {
  ident: string;
  airway?: string;
  flightLevel?: string;
  lat?: number;
  lon?: number;
  windDirDeg?: number;
  windSpeedKt?: number;
  oatC?: number;
  gsKt?: number;
  moraFt?: number;
}

export interface RouteFixBrief {
  ident: string;
  airway?: string;
  type?: string;
  lat?: number;
  lon?: number;
}

export interface FuelBrief {
  blockFuelKg: number;
  tripFuelKg: number;
  reserveFuelKg: number;
  alternateFuelKg: number;
  taxiFuelKg: number;
  contingencyFuelKg: number;
  contingencyPercent?: number;
  takeoffFuelKg?: number;
  landingFuelKg?: number;
  enduranceMinutes: number;
  source: 'simbrief' | 'local-estimator';
}

export interface PayloadBrief {
  passengerCount: number;
  cargoKg: number;
  payloadKg: number;
  estimatedZfwKg: number;
  averagePassengerKg: number;
  loadFactorPct?: number;
  oewKg?: number;
  towKg?: number;
  landingWeightKg?: number;
}

export interface DispatchBriefing {
  releaseNumber: string;
  flightNumber: string;
  dep: string;
  arr: string;
  aircraftType: string;
  planningMode?: 'simbrief-authoritative' | 'local-estimator';
  generation?: {
    mode: 'auto-local' | 'simbrief-imported';
    generatedAt: string;
    variabilityNote: string;
  };
  aircraftProfile?: {
    source: 'simbrief-airframe' | 'simbrief-ofp' | 'local-estimator';
    code: string;
    seats?: number;
    oewKg?: number;
    maxFuelKg?: number;
    note: string;
  };
  cruiseAltitude: string;
  routeText: string;
  route: {
    tokens: string[];
    fixes: RouteFixBrief[];
    distanceNm: number;
    estimatedEnrouteMinutes: number;
    source: 'simbrief' | 'local-estimator';
  };
  payload: PayloadBrief;
  fuel: FuelBrief;
  weather: {
    generatedAt: string;
    provider: string;
    departure?: WeatherBrief;
    arrival?: WeatherBrief;
    alternates: WeatherBrief[];
    /** Intentionally empty for Stage 4.1: route fixes are not airport stations and must not be queried as METAR/TAF IDs. */
    enroute: WeatherBrief[];
    enrouteWinds: EnrouteWindBrief[];
    maps: WeatherMapBrief[];
    notes: string[];
  };
  ofp: {
    text: string;
    source: 'simbrief' | 'local-estimator';
    generatedAt: string;
    limitations: string[];
    htmlAvailable?: boolean;
    pdfUrl?: string;
    imageLinks?: string[];
  };
}

export interface DispatchPlanningInput {
  flightNumber?: string;
  callsign?: string;
  dep: string;
  arr: string;
  aircraftType?: string;
  routeText?: string;
  cruiseAltitude?: string;
  plannedDepartureAt?: Date | null;
  plannedArrivalAt?: Date | null;
  passengerCount?: number | string | null;
  cargoKg?: number | string | null;
  alternate?: string | null;
  costIndex?: number | string | null;
  remarks?: string | null;
}

const AIRPORTS: Record<string, AirportBrief> = {
  ZSNJ: { icao: 'ZSNJ', name: 'Nanjing Dajiaochang / local training reference', lat: 32.0, lon: 118.8, elevationFt: 45 },
  ZSNB: { icao: 'ZSNB', name: 'Ningbo Lishe', lat: 29.8267, lon: 121.4619, elevationFt: 13 },
  ZSPD: { icao: 'ZSPD', name: 'Shanghai Pudong', lat: 31.1434, lon: 121.8052, elevationFt: 13 },
  ZSSS: { icao: 'ZSSS', name: 'Shanghai Hongqiao', lat: 31.1979, lon: 121.3363, elevationFt: 10 },
  ZBAA: { icao: 'ZBAA', name: 'Beijing Capital', lat: 40.0801, lon: 116.5846, elevationFt: 116 },
  ZBAD: { icao: 'ZBAD', name: 'Beijing Daxing', lat: 39.5098, lon: 116.4105, elevationFt: 98 },
  ZGGG: { icao: 'ZGGG', name: 'Guangzhou Baiyun', lat: 23.3924, lon: 113.2988, elevationFt: 50 },
  ZUUU: { icao: 'ZUUU', name: 'Chengdu Shuangliu', lat: 30.5785, lon: 103.9471, elevationFt: 1625 },
  ZUTF: { icao: 'ZUTF', name: 'Chengdu Tianfu', lat: 30.3190, lon: 104.4450, elevationFt: 1441 },
  ZLXY: { icao: 'ZLXY', name: "Xi'an Xianyang", lat: 34.4471, lon: 108.7516, elevationFt: 1572 },
  ZHHH: { icao: 'ZHHH', name: 'Wuhan Tianhe', lat: 30.7838, lon: 114.2081, elevationFt: 113 },
  ZPPP: { icao: 'ZPPP', name: 'Kunming Changshui', lat: 25.1019, lon: 102.9292, elevationFt: 6903 },
  ZSAM: { icao: 'ZSAM', name: 'Xiamen Gaoqi', lat: 24.5440, lon: 118.1277, elevationFt: 59 },
  ZGSZ: { icao: 'ZGSZ', name: 'Shenzhen Baoan', lat: 22.6393, lon: 113.8107, elevationFt: 13 }
};

type AircraftEstimate = {
  oeWeightKg: number;
  seats: number;
  cruiseKt: number;
  fuelBurnKgPerHour: number;
  taxiFuelKg: number;
  reserveMinutes: number;
  serviceCeiling: string;
  maxFuelKg: number;
  mtowKg: number;
  mlwKg: number;
  mzfwKg: number;
  loadFactorRange: [number, number];
  cargoPerPaxKgRange: [number, number];
  taxiFuelVariationKg: number;
  burnVariationPct: number;
};

const AIRCRAFT_ESTIMATES: Record<string, AircraftEstimate> = {
  B738: { oeWeightKg: 41400, seats: 162, cruiseKt: 440, fuelBurnKgPerHour: 2600, taxiFuelKg: 250, reserveMinutes: 45, serviceCeiling: 'FL370', maxFuelKg: 20800, mtowKg: 79000, mlwKg: 66300, mzfwKg: 62700, loadFactorRange: [0.58, 0.94], cargoPerPaxKgRange: [11, 24], taxiFuelVariationKg: 90, burnVariationPct: 0.08 },
  B737: { oeWeightKg: 41400, seats: 162, cruiseKt: 440, fuelBurnKgPerHour: 2600, taxiFuelKg: 250, reserveMinutes: 45, serviceCeiling: 'FL370', maxFuelKg: 20800, mtowKg: 79000, mlwKg: 66300, mzfwKg: 62700, loadFactorRange: [0.58, 0.94], cargoPerPaxKgRange: [11, 24], taxiFuelVariationKg: 90, burnVariationPct: 0.08 },
  B77W: { oeWeightKg: 167800, seats: 340, cruiseKt: 488, fuelBurnKgPerHour: 7800, taxiFuelKg: 900, reserveMinutes: 60, serviceCeiling: 'FL410', maxFuelKg: 145500, mtowKg: 351500, mlwKg: 251300, mzfwKg: 237700, loadFactorRange: [0.55, 0.96], cargoPerPaxKgRange: [18, 42], taxiFuelVariationKg: 260, burnVariationPct: 0.07 },
  B773: { oeWeightKg: 167800, seats: 340, cruiseKt: 488, fuelBurnKgPerHour: 7800, taxiFuelKg: 900, reserveMinutes: 60, serviceCeiling: 'FL410', maxFuelKg: 145500, mtowKg: 351500, mlwKg: 251300, mzfwKg: 237700, loadFactorRange: [0.55, 0.96], cargoPerPaxKgRange: [18, 42], taxiFuelVariationKg: 260, burnVariationPct: 0.07 },
  A320: { oeWeightKg: 42600, seats: 168, cruiseKt: 440, fuelBurnKgPerHour: 2500, taxiFuelKg: 230, reserveMinutes: 45, serviceCeiling: 'FL390', maxFuelKg: 19000, mtowKg: 77000, mlwKg: 66000, mzfwKg: 62500, loadFactorRange: [0.58, 0.94], cargoPerPaxKgRange: [10, 23], taxiFuelVariationKg: 80, burnVariationPct: 0.08 },
  A21N: { oeWeightKg: 51000, seats: 200, cruiseKt: 445, fuelBurnKgPerHour: 2700, taxiFuelKg: 260, reserveMinutes: 45, serviceCeiling: 'FL390', maxFuelKg: 24000, mtowKg: 97000, mlwKg: 79000, mzfwKg: 75600, loadFactorRange: [0.58, 0.95], cargoPerPaxKgRange: [10, 25], taxiFuelVariationKg: 90, burnVariationPct: 0.08 }
};

const ROUTE_IGNORED_TOKENS = new Set(['DCT', 'SID', 'STAR', 'NIL', 'N/A', 'DIRECT', 'AUTO']);

const LOCAL_ROUTE_VARIANTS: Record<string, string[]> = {
  'ZSNJ-ZSPD': ['DCT', 'DCT WXI DCT'],
  'ZSNJ-ZSSS': ['DCT', 'DCT WXI DCT'],
  'ZSSS-ZBAA': ['DCT', 'DCT HFE DCT'],
  'ZSPD-ZBAA': ['DCT', 'DCT HFE DCT'],
  'ZSNJ-ZBAA': ['DCT', 'DCT HFE DCT'],
  'ZBAA-ZGGG': ['DCT', 'DCT HFE DCT CH DCT'],
  'ZSSS-ZUUU': ['DCT', 'DCT HFE DCT WUH DCT'],
  'ZSPD-ZUUU': ['DCT', 'DCT HFE DCT WUH DCT'],
  'ZSNJ-ZUUU': ['DCT', 'DCT HFE DCT WUH DCT']
};

function randomBetween(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function randomInt(min: number, max: number): number {
  return Math.round(randomBetween(min, max));
}

function randomChoice<T>(items: T[], fallback: T): T {
  if (!items.length) return fallback;
  return items[Math.floor(Math.random() * items.length)] || fallback;
}

function roundTo(value: number, step: number): number {
  return Math.round(value / step) * step;
}

function autoRouteText(dep: string, arr: string, routeText?: string | null): string {
  const requested = String(routeText || '').trim().toUpperCase();
  if (requested && !['AUTO', 'DCT', 'DIRECT'].includes(requested)) return requested;
  const variants = LOCAL_ROUTE_VARIANTS[`${dep}-${arr}`] || [];
  return randomChoice(variants, 'DCT');
}

export function normalizeIcao(value: unknown): string {
  return String(value ?? '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
}

export function parseNumber(value: unknown, fallback = 0): number {
  if (value === null || value === undefined || value === '') return fallback;
  const numeric = Number(String(value).replace(/[^0-9.\-]/g, ''));
  return Number.isFinite(numeric) ? numeric : fallback;
}

export function releaseNumber(prefix = 'SKY'): string {
  const stamp = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 12);
  const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `${prefix}-${stamp}-${suffix}`;
}

export function isDispatchExpired(expiresAt?: Date | string | null): boolean {
  if (!expiresAt) return false;
  const date = expiresAt instanceof Date ? expiresAt : new Date(expiresAt);
  return Number.isFinite(date.getTime()) && date.getTime() < Date.now();
}

export function addMinutes(date: Date, minutes: number): Date {
  return new Date(date.getTime() + minutes * 60_000);
}

export function estimateScheduleArrival(dep: string, arr: string, aircraftType: string, plannedDepartureAt: Date): Date {
  const distanceNm = routeDistanceNm(dep, arr, []);
  const model = modelEstimate(aircraftType);
  const airborneMinutes = Math.max(35, Math.round((distanceNm / model.cruiseKt) * 60));
  return addMinutes(plannedDepartureAt, airborneMinutes + 30);
}

export async function buildDispatchBriefing(input: DispatchPlanningInput): Promise<DispatchBriefing> {
  const dep = normalizeIcao(input.dep);
  const arr = normalizeIcao(input.arr);
  const aircraftType = String(input.aircraftType || 'B738').trim().toUpperCase();
  const flightNumber = String(input.flightNumber || input.callsign || `SKY${Date.now().toString().slice(-4)}`).trim().toUpperCase();
  const model = modelEstimate(aircraftType);
  const routeText = autoRouteText(dep, arr, input.routeText);
  const tokens = parseRouteTokens(routeText);
  const distanceNm = routeDistanceNm(dep, arr, tokens);
  const cruiseAltitude = String(input.cruiseAltitude || chooseCruiseAltitude(distanceNm, model.serviceCeiling)).trim().toUpperCase();
  const estimatedEnrouteMinutes = Math.max(25, Math.round((distanceNm / model.cruiseKt) * 60));
  const payload = buildPayload(input, model);
  const fuel = buildFuel(distanceNm, estimatedEnrouteMinutes, model, payload);
  const weather = await buildWeatherBrief(dep, arr, input.alternate);
  weather.notes.push('本地签派每次生成都会重新抽取载客率、货物量、滑行油、航路修正、备份油和巡航高度；管理员只需要维护排班，具体签派数据由系统生成。');

  return {
    releaseNumber: releaseNumber(flightNumber),
    flightNumber,
    dep,
    arr,
    aircraftType,
    planningMode: 'local-estimator',
    generation: {
      mode: 'auto-local',
      generatedAt: new Date().toISOString(),
      variabilityNote: 'Local dispatch is intentionally re-generated with controlled random operational variation for each schedule instance or refresh.'
    },
    aircraftProfile: {
      source: 'local-estimator',
      code: aircraftType,
      seats: model.seats,
      oewKg: model.oeWeightKg,
      maxFuelKg: model.maxFuelKg,
      note: '本地构型用于社区训练估算：包含座位数、OEW、最大燃油、MTOW/MLW/MZFW、典型巡航与燃油消耗参数；不替代真实航司性能计算。'
    },
    cruiseAltitude,
    routeText,
    route: {
      tokens,
      fixes: tokens.filter(token => !ROUTE_IGNORED_TOKENS.has(token)).slice(0, 80).map(ident => ({ ident })),
      distanceNm,
      estimatedEnrouteMinutes,
      source: 'local-estimator'
    },
    payload,
    fuel,
    weather,
    ofp: {
      text: renderLocalOfp({ flightNumber, dep, arr, aircraftType, cruiseAltitude, routeText, distanceNm, estimatedEnrouteMinutes, payload, fuel, plannedDepartureAt: input.plannedDepartureAt || null, plannedArrivalAt: input.plannedArrivalAt || null }),
      source: 'local-estimator',
      generatedAt: new Date().toISOString(),
      limitations: [
        '本地 OFP 为社区训练估算，不能替代真实航空运行签派。',
        '燃油、载荷和舱单由本站按机型构型和受控随机波动生成；每个排班实例会有不同舱单和油量。',
        '航路优先采用社区已维护的 route library；没有可靠航路时使用 DCT，不伪造完整导航数据库。'
      ]
    }
  };
}

export async function briefingFromSimbrief(summary: SimbriefSummary, raw: unknown, fallback: DispatchPlanningInput): Promise<DispatchBriefing> {
  const dep = normalizeIcao(summary.origin || fallback.dep);
  const arr = normalizeIcao(summary.destination || fallback.arr);
  const aircraftType = String(summary.aircraftType || fallback.aircraftType || 'B738').trim().toUpperCase();
  const routeText = String(summary.route || fallback.routeText || 'DCT').trim().toUpperCase();
  const tokens = parseRouteTokens(routeText);
  const distanceNm = Math.round(parseNumber(summary.distance, routeDistanceNm(dep, arr, tokens)));
  const eteMinutes = parseEteMinutes(summary.ete) || Math.max(25, Math.round((distanceNm / modelEstimate(aircraftType).cruiseKt) * 60));
  const model = modelEstimate(aircraftType);
  const localPayload = buildPayload(fallback, model);
  const payload = buildPayloadFromSimbrief(summary, localPayload);
  const localFuel = buildFuel(distanceNm, eteMinutes, model, localPayload);
  const fuel = buildFuelFromSimbrief(summary, localFuel, model);
  const weather = await buildWeatherBrief(dep, arr, fallback.alternate);
  weather.enrouteWinds = buildEnrouteWindsFromSimbrief(summary);
  if (weather.enrouteWinds.length) {
    weather.notes.push('航路风温来自 SimBrief navlog；本站已删除“把航路点前四位当作机场 ICAO 查询 METAR/TAF”的不专业逻辑。');
  } else {
    weather.notes.push('该 SimBrief OFP 未提供可解析 navlog 风温；请在 SimBrief 生成选项中启用 Detailed Navlog。');
  }
  const fixes = Array.isArray(summary.navlog)
    ? summary.navlog.slice(0, 180).map(fix => ({ ident: fix.ident || '', type: fix.type, lat: parseOptionalNumber(fix.lat), lon: parseOptionalNumber(fix.lon), airway: fix.airway })).filter(fix => fix.ident)
    : tokens.filter(token => !ROUTE_IGNORED_TOKENS.has(token)).map(ident => ({ ident }));

  return {
    releaseNumber: releaseNumber(summary.callsign || summary.flightNumber || fallback.callsign || 'SKY'),
    flightNumber: String(summary.flightNumber || fallback.flightNumber || fallback.callsign || '').toUpperCase(),
    dep,
    arr,
    aircraftType,
    planningMode: 'simbrief-authoritative',
    generation: {
      mode: 'simbrief-imported',
      generatedAt: new Date().toISOString(),
      variabilityNote: 'Imported OFP is authoritative for this dispatch until another SimBrief import is requested.'
    },
    aircraftProfile: {
      source: 'simbrief-ofp',
      code: aircraftType,
      seats: model.seats,
      oewKg: payload.oewKg,
      maxFuelKg: model.maxFuelKg,
      note: '燃油、载荷、ZFW/TOW/LDW 优先采用 SimBrief latest OFP。若用户在 SimBrief 使用自定义 airframe/profile，其结果已体现在 OFP 中。'
    },
    cruiseAltitude: String(summary.cruiseAltitude || fallback.cruiseAltitude || chooseCruiseAltitude(distanceNm, model.serviceCeiling)).toUpperCase(),
    routeText,
    route: { tokens, fixes, distanceNm, estimatedEnrouteMinutes: eteMinutes, source: 'simbrief' },
    payload,
    fuel,
    weather,
    ofp: {
      text: renderSimbriefOfp(summary, raw, { flightNumber: summary.flightNumber || fallback.flightNumber || '', dep, arr, aircraftType, cruiseAltitude: summary.cruiseAltitude || fallback.cruiseAltitude || '', routeText, distanceNm, estimatedEnrouteMinutes: eteMinutes, payload, fuel, plannedDepartureAt: fallback.plannedDepartureAt || null, plannedArrivalAt: fallback.plannedArrivalAt || null }),
      source: 'simbrief',
      generatedAt: new Date().toISOString(),
      limitations: [
        'SimBrief OFP 由用户 latest OFP 导入；站内燃油、载荷、航路和 navlog 风温会优先采用 SimBrief 数据。',
        'SimBrief plan_html 不再直接渲染为网页 HTML；本站仅显示清洗后的文本和提取出的外部图片/PDF链接，以避免 XSS 和样式污染。',
        '如需完全一致的 LIDO/PDF 排版，仍建议打开 SimBrief 原始 OFP/PDF。'
      ],
      htmlAvailable: Boolean(summary.ofp?.html),
      pdfUrl: summary.ofp?.pdfUrl,
      imageLinks: summary.ofp?.imageLinks || []
    }
  };
}

function buildPayloadFromSimbrief(summary: SimbriefSummary, fallback: PayloadBrief): PayloadBrief {
  const weights = summary.weights || {};
  const passengerCount = positiveNumber(weights.passengerCount) ?? fallback.passengerCount;
  const cargoKg = positiveNumber(weights.cargoKg) ?? fallback.cargoKg;
  const payloadKg = positiveNumber(weights.payloadKg) ?? Math.round(passengerCount * fallback.averagePassengerKg + cargoKg);
  const estimatedZfwKg = positiveNumber(weights.zfwKg) ?? fallback.estimatedZfwKg;
  return {
    passengerCount,
    cargoKg,
    payloadKg,
    estimatedZfwKg,
    averagePassengerKg: fallback.averagePassengerKg,
    oewKg: positiveNumber(weights.oewKg),
    towKg: positiveNumber(weights.towKg),
    landingWeightKg: positiveNumber(weights.landingWeightKg)
  };
}

function buildFuelFromSimbrief(summary: SimbriefSummary, fallback: FuelBrief, model: ReturnType<typeof modelEstimate>): FuelBrief {
  const plan = summary.fuelPlan || {};
  const blockFuelKg = positiveNumber(plan.blockFuel) ?? fallback.blockFuelKg;
  const tripFuelKg = positiveNumber(plan.tripFuel) ?? fallback.tripFuelKg;
  const reserveFuelKg = positiveNumber(plan.reserveFuel) ?? fallback.reserveFuelKg;
  const alternateFuelKg = positiveNumber(plan.alternateFuel) ?? fallback.alternateFuelKg;
  const taxiFuelKg = positiveNumber(plan.taxiFuel) ?? fallback.taxiFuelKg;
  const contingencyFuelKg = positiveNumber(plan.contingencyFuel) ?? fallback.contingencyFuelKg;
  return {
    blockFuelKg,
    tripFuelKg,
    reserveFuelKg,
    alternateFuelKg,
    taxiFuelKg,
    contingencyFuelKg,
    takeoffFuelKg: positiveNumber(plan.takeoffFuel),
    landingFuelKg: positiveNumber(plan.landingFuel),
    enduranceMinutes: Math.round((blockFuelKg / model.fuelBurnKgPerHour) * 60),
    source: 'simbrief'
  };
}

function buildEnrouteWindsFromSimbrief(summary: SimbriefSummary): EnrouteWindBrief[] {
  return (summary.navlog || [])
    .filter(fix => fix.ident && (fix.windDirDeg !== undefined || fix.windSpeedKt !== undefined || fix.oatC !== undefined))
    .slice(0, 120)
    .map(fix => ({
      ident: String(fix.ident || '').toUpperCase(),
      airway: fix.airway,
      flightLevel: fix.flightLevel,
      lat: parseOptionalNumber(fix.lat),
      lon: parseOptionalNumber(fix.lon),
      windDirDeg: positiveNumber(fix.windDirDeg),
      windSpeedKt: positiveNumber(fix.windSpeedKt),
      oatC: parseOptionalNumber(fix.oatC),
      gsKt: positiveNumber(fix.gsKt),
      moraFt: positiveNumber(fix.moraFt)
    }));
}

function positiveNumber(value: unknown): number | undefined {
  const numeric = parseOptionalNumber(value);
  return numeric !== undefined && numeric >= 0 ? Math.round(numeric) : undefined;
}

function parseRouteTokens(routeText: string): string[] {
  return routeText
    .toUpperCase()
    .replace(/[\r\n,]+/g, ' ')
    .split(/\s+/)
    .map(token => token.trim())
    .filter(Boolean)
    .slice(0, 140);
}

function parseOptionalNumber(value: unknown): number | undefined {
  const numeric = parseNumber(value, Number.NaN);
  return Number.isFinite(numeric) ? numeric : undefined;
}

function parseEteMinutes(ete: string): number {
  const text = String(ete || '').trim();
  if (!text) return 0;
  const hhmm = text.match(/^(\d{1,2}):(\d{2})$/);
  if (hhmm) return Number(hhmm[1]) * 60 + Number(hhmm[2]);
  const hours = text.match(/(\d+(?:\.\d+)?)\s*h/i);
  const minutes = text.match(/(\d+)\s*m/i);
  return Math.round(parseNumber(hours?.[1], 0) * 60 + parseNumber(minutes?.[1], 0));
}

function modelEstimate(aircraftType: string) {
  return AIRCRAFT_ESTIMATES[aircraftType.toUpperCase()] || AIRCRAFT_ESTIMATES.B738;
}

function buildPayload(input: DispatchPlanningInput, model: ReturnType<typeof modelEstimate>): PayloadBrief {
  const averagePassengerKg = 84;
  const generatedLoadFactor = randomBetween(model.loadFactorRange[0], model.loadFactorRange[1]);
  const passengerCount = Math.min(model.seats, Math.max(0, Math.round(parseNumber(input.passengerCount, Math.round(model.seats * generatedLoadFactor)))));
  const cargoPerPax = randomBetween(model.cargoPerPaxKgRange[0], model.cargoPerPaxKgRange[1]);
  const generatedCargoKg = roundTo(passengerCount * cargoPerPax + randomBetween(0, Math.max(80, model.seats * 1.5)), 10);
  const cargoKg = Math.max(0, Math.round(parseNumber(input.cargoKg, generatedCargoKg)));
  const payloadKg = Math.round(passengerCount * averagePassengerKg + cargoKg);
  const estimatedZfwKg = Math.min(model.mzfwKg, Math.round(model.oeWeightKg + payloadKg));
  return { passengerCount, cargoKg, payloadKg, estimatedZfwKg, averagePassengerKg, loadFactorPct: Math.round((passengerCount / Math.max(1, model.seats)) * 100), oewKg: model.oeWeightKg };
}

function buildFuel(distanceNm: number, estimatedEnrouteMinutes: number, model: ReturnType<typeof modelEstimate>, payload: PayloadBrief): FuelBrief {
  const weightFactor = 1 + Math.max(-0.04, Math.min(0.08, ((payload.payloadKg / Math.max(1, model.seats)) - 102) / 1800));
  const burnVariation = randomBetween(1 - model.burnVariationPct, 1 + model.burnVariationPct);
  const tripFuelKg = roundTo((estimatedEnrouteMinutes / 60) * model.fuelBurnKgPerHour * 1.07 * burnVariation * weightFactor, 10);
  const reserveFuelKg = roundTo((model.reserveMinutes / 60) * model.fuelBurnKgPerHour * randomBetween(0.96, 1.06), 10);
  const contingencyPercent = randomChoice([3, 5, 5, 5, 7], 5);
  const contingencyFuelKg = Math.max(roundTo(tripFuelKg * contingencyPercent / 100, 10), model.seats > 220 ? 1200 : 300);
  const alternateDistanceNm = Math.max(80, Math.min(280, distanceNm * randomBetween(0.12, 0.24)));
  const alternateFuelKg = roundTo(Math.max((alternateDistanceNm / model.cruiseKt) * model.fuelBurnKgPerHour * randomBetween(0.95, 1.12), model.seats > 220 ? 1600 : 500), 10);
  const taxiFuelKg = Math.max(80, roundTo(model.taxiFuelKg + randomBetween(-model.taxiFuelVariationKg, model.taxiFuelVariationKg), 10));
  let blockFuelKg = tripFuelKg + reserveFuelKg + contingencyFuelKg + alternateFuelKg + taxiFuelKg;
  blockFuelKg = Math.min(model.maxFuelKg, roundTo(blockFuelKg, 10));
  return {
    blockFuelKg,
    tripFuelKg,
    reserveFuelKg,
    alternateFuelKg,
    taxiFuelKg,
    contingencyFuelKg,
    contingencyPercent,
    takeoffFuelKg: Math.max(0, blockFuelKg - taxiFuelKg),
    landingFuelKg: Math.max(0, blockFuelKg - taxiFuelKg - tripFuelKg),
    enduranceMinutes: Math.round((blockFuelKg / model.fuelBurnKgPerHour) * 60),
    source: 'local-estimator'
  };
}

function chooseCruiseAltitude(distanceNm: number, ceiling: string): string {
  if (distanceNm < 180) return randomChoice(['FL210', 'FL230', 'FL250'], 'FL230');
  if (distanceNm < 450) return randomChoice(['FL290', 'FL310', 'FL330'], 'FL310');
  if (distanceNm < 1000) return randomChoice(['FL330', 'FL350', 'FL370'], 'FL350');
  return randomChoice(['FL350', 'FL370', ceiling], ceiling);
}

function routeDistanceNm(dep: string, arr: string, tokens: string[]): number {
  const direct = directDistanceNm(dep, arr);
  if (direct > 0) {
    const airwayFactor = tokens.length > 4 ? 1.08 : 1.04;
    return Math.round(direct * airwayFactor);
  }
  return Math.max(180, tokens.length * 55);
}

function directDistanceNm(dep: string, arr: string): number {
  const a = AIRPORTS[dep];
  const b = AIRPORTS[arr];
  if (!a?.lat || !a?.lon || !b?.lat || !b?.lon) return 0;
  const r = 3440.065;
  const lat1 = degreesToRadians(a.lat);
  const lat2 = degreesToRadians(b.lat);
  const dLat = degreesToRadians(b.lat - a.lat);
  const dLon = degreesToRadians(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * r * Math.asin(Math.sqrt(h)));
}

function degreesToRadians(value: number): number {
  return value * Math.PI / 180;
}

async function buildWeatherBrief(dep: string, arr: string, alternate?: string | null): Promise<DispatchBriefing['weather']> {
  const alt = normalizeIcao(alternate || '');
  const airports = Array.from(new Set([dep, arr, alt].filter(Boolean)));
  const results = await Promise.all(airports.map(icao => fetchAirportWeather(icao)));
  return {
    generatedAt: new Date().toISOString(),
    provider: 'NOAA Aviation Weather Center Data API / SimBrief navlog when imported',
    departure: results.find(item => item.icao === dep),
    arrival: results.find(item => item.icao === arr),
    alternates: results.filter(item => item.icao !== dep && item.icao !== arr && item.icao === alt),
    enroute: [],
    enrouteWinds: [],
    maps: [
      {
        title: 'AWC Significant Weather / SIGWX',
        source: 'NOAA Aviation Weather Center',
        url: 'https://aviationweather.gov/sigwx/',
        kind: 'sigwx',
        note: '查看高空显著天气、对流、颠簸、结冰等。Stage 4.2 仍只提供可靠外部图层链接，不在本站伪造航路天气图。'
      },
      {
        title: 'AWC Graphical Forecasts for Aviation',
        source: 'NOAA Aviation Weather Center',
        url: 'https://aviationweather.gov/gfa/',
        kind: 'gfa',
        note: '查看云、能见度、降水、雷暴、温度、风、颠簸和结冰图层。'
      },
      {
        title: 'Open-Meteo GFS / pressure-level winds',
        source: 'Open-Meteo / NOAA GFS',
        url: 'https://open-meteo.com/en/docs/gfs-api',
        kind: 'wind',
        note: '后续可按 SimBrief navlog 坐标抽样 250/300/340/390 hPa 风温，生成站内剖面图；本阶段先显示 SimBrief navlog 风温。'
      }
    ],
    notes: ['本站只查询起飞、落地和备降机场 METAR/TAF；航路点不再被当作机场气象站。航路风温优先使用 SimBrief navlog，后续可接 WAFS/GRIB 或 Open-Meteo/GFS 格点抽样。']
  };
}

async function fetchAirportWeather(icao: string): Promise<WeatherBrief> {
  const base = { icao, source: 'aviationweather.gov' };
  try {
    const [metar, taf] = await Promise.all([fetchWeatherReport('metar', icao), fetchWeatherReport('taf', icao)]);
    return {
      ...base,
      metar: metar.rawOb || metar.raw_text || null,
      taf: taf.rawTAF || taf.raw_text || null,
      observationTime: metar.obsTime || metar.observation_time || null,
      forecastTime: taf.issueTime || taf.issue_time || null
    };
  } catch (error) {
    return { ...base, metar: null, taf: null, observationTime: null, forecastTime: null, error: error instanceof Error ? error.message : 'Weather fetch failed' };
  }
}

async function fetchWeatherReport(kind: 'metar' | 'taf', icao: string): Promise<any> {
  const url = new URL(`https://aviationweather.gov/api/data/${kind}`);
  url.searchParams.set('ids', icao);
  url.searchParams.set('format', 'json');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    const response = await fetch(url, { signal: controller.signal, headers: { 'user-agent': 'Skybridge-MSFS-Dispatch/0.4' } });
    if (response.status === 204) return {};
    const text = await response.text();
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = JSON.parse(text || '[]');
    return Array.isArray(data) ? (data[0] || {}) : data;
  } finally {
    clearTimeout(timer);
  }
}

function renderLocalOfp(input: { flightNumber: string; dep: string; arr: string; aircraftType: string; cruiseAltitude: string; routeText: string; distanceNm: number; estimatedEnrouteMinutes: number; payload: PayloadBrief; fuel: FuelBrief; plannedDepartureAt: Date | null; plannedArrivalAt: Date | null }): string {
  return [
    `SKYBRIDGE MSFS DISPATCH RELEASE ${input.flightNumber}`,
    `DEP/ARR: ${input.dep} -> ${input.arr}`,
    `AIRCRAFT: ${input.aircraftType}  CRZ: ${input.cruiseAltitude}`,
    `STD: ${formatUtc(input.plannedDepartureAt)}  STA: ${formatUtc(input.plannedArrivalAt)}`,
    `DIST: ${input.distanceNm} NM  ETE: ${Math.floor(input.estimatedEnrouteMinutes / 60)}:${String(input.estimatedEnrouteMinutes % 60).padStart(2, '0')}`,
    `PAX: ${input.payload.passengerCount}  LF: ${input.payload.loadFactorPct ?? '-'}%  CARGO: ${input.payload.cargoKg} KG  PAYLOAD: ${input.payload.payloadKg} KG  ZFW EST: ${input.payload.estimatedZfwKg} KG`,
    `FUEL KG: BLOCK ${input.fuel.blockFuelKg} / TRIP ${input.fuel.tripFuelKg} / RSV ${input.fuel.reserveFuelKg} / ALT ${input.fuel.alternateFuelKg} / TAXI ${input.fuel.taxiFuelKg} / CONT ${input.fuel.contingencyFuelKg} (${input.fuel.contingencyPercent ?? 5}%)`,
    `ROUTE: ${input.routeText}`
  ].join('\n');
}

function renderSimbriefOfp(summary: SimbriefSummary, raw: unknown, fallback: Parameters<typeof renderLocalOfp>[0]): string {
  const importedText = normalizeOfpText(summary.ofp?.text || extractRawSimbriefText(raw));
  const header = [
    `SKYBRIDGE MSFS SIMBRIEF RELEASE ${summary.flightNumber || fallback.flightNumber}`,
    `DEP/ARR: ${summary.origin || fallback.dep} -> ${summary.destination || fallback.arr}`,
    `AIRCRAFT: ${summary.aircraftType || fallback.aircraftType}  CRZ: ${summary.cruiseAltitude || fallback.cruiseAltitude}`,
    `DIST: ${summary.distance || fallback.distanceNm} NM  ETE: ${summary.ete || `${Math.floor(fallback.estimatedEnrouteMinutes / 60)}:${String(fallback.estimatedEnrouteMinutes % 60).padStart(2, '0')}`}`,
    `SOURCE: SimBrief latest OFP fetcher`,
    ''
  ].join('\n');
  if (importedText) return `${header}${importedText}`.slice(0, 90_000);
  return renderLocalOfp(fallback).replace('SKYBRIDGE MSFS DISPATCH RELEASE', 'SKYBRIDGE MSFS SIMBRIEF RELEASE');
}

function extractRawSimbriefText(raw: unknown): string {
  const rawAny = raw as any;
  return String(rawAny?.text?.plan_text || rawAny?.text?.ofp_text || rawAny?.ofp?.text || rawAny?.text?.plan_html || rawAny?.text?.ofp_html || '');
}

function normalizeOfpText(value: unknown): string {
  const text = String(value || '');
  if (!text.trim()) return '';
  return stripHtmlToText(text)
    .replace(/\r/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{4,}/g, '\n\n\n')
    .trim();
}

function stripHtmlToText(html: string): string {
  return decodeHtml(html)
    .replace(/<!--([\s\S]*?)-->/g, '')
    .replace(/<\s*br\s*\/?\s*>/gi, '\n')
    .replace(/<\s*\/\s*(p|div|h\d|tr|table|section|tbody|thead|ul|ol|li)\s*>/gi, '\n')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n');
}

function decodeHtml(text: string): string {
  return text
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function formatUtc(date: Date | null): string {
  if (!date) return '-';
  return date.toISOString().replace(/\.\d{3}Z$/, 'Z');
}
