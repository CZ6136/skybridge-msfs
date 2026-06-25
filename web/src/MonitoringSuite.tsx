import { useEffect, useMemo, useState } from 'react';
import type { MouseEvent as ReactMouseEvent } from 'react';
import { adminDeleteMonitoringFlight, adminReviewMonitoringFlight, deleteMonitoringFlight, getMonitoringAdmin, getMonitoringAdminFlight, getMonitoringFlight, getMonitoringMe, jumpseatAircraft, jumpseatMe, reportMonitoringAbnormal, updateMonitoringUser } from './monitoringApi';
import type { MonitoringAdminPayload, MonitoringMePayload, MonitoringSession } from './monitoringTypes';

type Tab = 'profile' | 'flights' | 'flightDetail' | 'positions' | 'rules' | 'admin';
const rankBars: Record<string, number> = { CADET: 1, SO: 2, FO: 3, CAPT: 4, INSTRUCTOR: 4, STUDENT: 1 };
const rankNames: Record<string, string> = { CADET: '学员', SO: '第二副驾驶', FO: '第一副驾驶', CAPT: '机长', INSTRUCTOR: '教员' };

function hours(seconds?: number) { return `${((seconds || 0) / 3600).toFixed(1)} h`; }
function fmtDate(value?: string) { return value ? new Date(value).toLocaleString() : '-'; }
function fmtDuration(seconds?: number) {
  const total = Math.max(0, Number(seconds || 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  return h > 0 ? `${h} 小时 ${m} 分钟` : `${m} 分钟`;
}
function statusText(value?: string) { return value === 'PASSED' ? '通过' : value === 'MANUAL_REVIEW' ? '人工复核' : value === 'ACCIDENT' ? '事故 / 作废' : value === 'FAILED' ? '不通过' : value === 'REVIEWED' ? '已复核' : value || '-'; }
function parseQualificationText(value: string) { return value.split(/[,，\s]+/).map(item => item.trim().toUpperCase()).filter(Boolean); }
function textOrDash(value: unknown, suffix = '') {
  if (value === null || value === undefined || value === '') return '-';
  return `${value}${suffix}`;
}

function Shoulder({ rankCode }: { rankCode?: string }) {
  const bars = rankBars[String(rankCode || 'CADET').toUpperCase()] || 1;
  return <div className="shoulder-board" title="职级肩章">{Array.from({ length: bars }).map((_, i) => <span key={i} />)}</div>;
}


function formatElapsed(seconds: number) {
  const total = Math.max(0, Math.round(seconds || 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatSampleClock(timestamp?: string | null) {
  if (!timestamp) return '';
  const value = new Date(timestamp);
  return Number.isNaN(value.getTime()) ? '' : value.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function TelemetryChart({ session }: { session?: MonitoringSession | null }) {
  const series = session?.evaluation?.telemetrySeries || [];
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  if (!series.length) return <div className="chart-empty">暂无可绘制的高度 / 地速曲线。旧记录如果没有保存采样数据，请运行补丁内的回填脚本。</div>;
  const width = 900;
  const height = 320;
  const pad = { left: 30, right: 22, top: 24, bottom: 42 };
  const xs = series.map(p => Number(p.elapsedSec || 0));
  const maxX = Math.max(1, ...xs);
  const altValues = series.map(p => Number(p.altitudeFt || 0));
  const spdValues = series.map(p => Number(p.groundSpeedKt || 0));
  const maxAlt = Math.max(100, ...altValues) * 1.08;
  const maxSpd = Math.max(100, ...spdValues) * 1.08;
  const plotWidth = width - pad.left - pad.right;
  const plotHeight = height - pad.top - pad.bottom;
  const x = (sec: number) => pad.left + sec / maxX * plotWidth;
  const yAlt = (alt: number) => pad.top + (1 - Math.max(0, alt) / maxAlt) * plotHeight;
  const ySpd = (spd: number) => pad.top + (1 - Math.max(0, spd) / maxSpd) * plotHeight;
  const altPath = series.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(Number(p.elapsedSec || 0)).toFixed(1)},${yAlt(Number(p.altitudeFt || 0)).toFixed(1)}`).join(' ');
  const spdPath = series.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(Number(p.elapsedSec || 0)).toFixed(1)},${ySpd(Number(p.groundSpeedKt || 0)).toFixed(1)}`).join(' ');
  const durationMin = Math.round(maxX / 60);
  const xTicks = [0, .25, .5, .75, 1].map(ratio => ({ ratio, sec: Math.round(maxX * ratio), x: pad.left + plotWidth * ratio }));
  const hover = hoverIndex === null ? null : series[hoverIndex];
  const hoverX = hover ? x(Number(hover.elapsedSec || 0)) : 0;
  const hoverAltY = hover ? yAlt(Number(hover.altitudeFt || 0)) : 0;
  const hoverSpdY = hover ? ySpd(Number(hover.groundSpeedKt || 0)) : 0;
  const tooltipWidth = 224;
  const tooltipHeight = hover?.timestamp ? 96 : 78;
  const tooltipX = hoverX > width - pad.right - tooltipWidth - 12 ? hoverX - tooltipWidth - 12 : hoverX + 12;
  const tooltipY = hover ? Math.max(pad.top + 4, Math.min(height - pad.bottom - tooltipHeight - 4, Math.min(hoverAltY, hoverSpdY) - tooltipHeight / 2)) : 0;

  function handleMouseMove(event: ReactMouseEvent<SVGSVGElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width) return;
    const viewX = (event.clientX - rect.left) / rect.width * width;
    const clampedX = Math.max(pad.left, Math.min(width - pad.right, viewX));
    const targetSec = (clampedX - pad.left) / plotWidth * maxX;
    let nearest = 0;
    let distance = Number.POSITIVE_INFINITY;
    for (let i = 0; i < series.length; i += 1) {
      const nextDistance = Math.abs(Number(series[i].elapsedSec || 0) - targetSec);
      if (nextDistance < distance) {
        nearest = i;
        distance = nextDistance;
      }
    }
    setHoverIndex(nearest);
  }

  return <div className="telemetry-chart-card">
    <div className="chart-legend"><span className="alt-line">高度</span><span className="spd-line">地速</span><em>总时长约 {durationMin} 分钟</em></div>
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Altitude and groundspeed curves" onMouseMove={handleMouseMove} onMouseLeave={() => setHoverIndex(null)}>
      <rect x="0" y="0" width={width} height={height} rx="18" className="chart-bg" />
      {[0, .25, .5, .75, 1].map(t => <line key={t} x1={pad.left} x2={width - pad.right} y1={pad.top + t * plotHeight} y2={pad.top + t * plotHeight} className="chart-grid" />)}
      <line x1={pad.left} x2={width - pad.right} y1={height - pad.bottom} y2={height - pad.bottom} className="chart-axis" />
      <line x1={pad.left} x2={pad.left} y1={pad.top} y2={height - pad.bottom} className="chart-axis" />
      <path d={altPath} className="chart-altitude" />
      <path d={spdPath} className="chart-speed" />
      {xTicks.map(tick => <g key={tick.ratio}>
        <line x1={tick.x} x2={tick.x} y1={height - pad.bottom} y2={height - pad.bottom + 5} className="chart-axis" />
        <text x={tick.x} y={height - 13} textAnchor={tick.ratio === 0 ? 'start' : tick.ratio === 1 ? 'end' : 'middle'} className="chart-label">{formatElapsed(tick.sec)}</text>
      </g>)}
      {hover && <g className="chart-hover-layer" aria-hidden="true">
        <line x1={hoverX} x2={hoverX} y1={pad.top} y2={height - pad.bottom} className="chart-hover-guide" />
        <circle cx={hoverX} cy={hoverAltY} r="5" className="chart-hover-dot chart-hover-altitude" />
        <circle cx={hoverX} cy={hoverSpdY} r="5" className="chart-hover-dot chart-hover-speed" />
        <rect x={tooltipX} y={tooltipY} width={tooltipWidth} height={tooltipHeight} rx="10" className="chart-tooltip-bg" />
        <text x={tooltipX + 12} y={tooltipY + 21} className="chart-tooltip-title">经过时间 {formatElapsed(Number(hover.elapsedSec || 0))}</text>
        {hover.timestamp && <text x={tooltipX + 12} y={tooltipY + 40} className="chart-tooltip-text">实际时刻 {formatSampleClock(hover.timestamp)}</text>}
        <text x={tooltipX + 12} y={tooltipY + (hover.timestamp ? 61 : 42)} className="chart-tooltip-text">高度 {Math.round(Number(hover.altitudeFt || 0)).toLocaleString()} ft</text>
        <text x={tooltipX + 12} y={tooltipY + (hover.timestamp ? 82 : 63)} className="chart-tooltip-text">地速 {Math.round(Number(hover.groundSpeedKt || 0))} kt</text>
      </g>}
      <rect x={pad.left} y={pad.top} width={plotWidth} height={plotHeight} className="chart-hover-capture" />
    </svg>
  </div>;
}

function runwaySourceLabel(source?: string | null) {
  switch (String(source || '').toUpperCase()) {
    case 'SIMCONNECT_FACILITY_RUNWAYS': return 'SimConnect跑道几何';
    case 'SIMCONNECT_ON_ANY_RUNWAY': return 'SimConnect ON ANY RUNWAY保底';
    case 'NO_SIMCONNECT_RUNWAY_CATALOG': return '无SimConnect跑道目录';
    case 'NO_RUNWAY_CATALOG': return '无跑道目录';
    default: return source || '-';
  }
}
function finiteNumber(value: unknown): number | null {
  const next = Number(value);
  return Number.isFinite(next) ? next : null;
}

function pointDistance(a: any, b: any) {
  const ax = finiteNumber(a?.alongM);
  const ay = finiteNumber(a?.lateralM);
  const bx = finiteNumber(b?.alongM);
  const by = finiteNumber(b?.lateralM);
  if (ax === null || ay === null || bx === null || by === null) return Number.POSITIVE_INFINITY;
  return Math.hypot(ax - bx, ay - by);
}

function touchdownRunwayKey(event: any) {
  return String(event?.physicalRunway || event?.nearestRunway || event?.runway || event?.runwaySource || '').trim().toUpperCase();
}

function touchdownMarkerEvents(touchdown: any) {
  const events = Array.isArray(touchdown?.touchdowns) ? touchdown.touchdowns.filter((event: any) => event?.runwayTouchdown) : [];
  if (!events.length && touchdown?.runwayTouchdown) return [{ ...touchdown, ordinal: 1, final: true, runwayTouchdown: touchdown.runwayTouchdown }];
  if (events.length <= 1) return events;
  const keys = events.map(touchdownRunwayKey).filter(Boolean);
  const distinct = new Set(keys);
  if (distinct.size > 1) return events.filter((event: any) => event.final).slice(-1);
  return events;
}

function findRunwayExitMarker(touchdown: any, track: any[]) {
  if (!touchdown?.runwayTouchdown || !Array.isArray(track) || track.length < 2) return null;
  const touchdownPoint = touchdown.runwayTouchdown;
  let touchdownIndex = 0;
  let bestDistance = Number.POSITIVE_INFINITY;
  track.forEach((point, index) => {
    const distance = pointDistance(point, touchdownPoint);
    if (distance < bestDistance) {
      bestDistance = distance;
      touchdownIndex = index;
    }
  });

  let wasInside = Boolean(track[touchdownIndex]?.inside || touchdownPoint?.inside);
  for (let index = touchdownIndex + 1; index < track.length; index += 1) {
    const point = track[index];
    if (point?.inside) {
      wasInside = true;
      continue;
    }
    if (!wasInside) continue;
    const along = finiteNumber(point?.alongM);
    if (along === null) continue;
    return { ...point, alongM: along };
  }

  const lastInside = [...track].slice(touchdownIndex).reverse().find(point => point?.inside && finiteNumber(point?.alongM) !== null);
  return lastInside ? { ...lastInside, alongM: finiteNumber(lastInside.alongM) } : null;
}

function RunwayView({ session }: { session?: MonitoringSession | null }) {
  const evaluation: any = session?.evaluation || {};
  const touchdown = evaluation?.touchdown;
  const track = touchdown?.runwayTrack || [];
  const exitMarker = findRunwayExitMarker(touchdown, track);
  const markers = touchdownMarkerEvents(touchdown);
  const rawTouchdowns = Array.isArray(touchdown?.touchdowns) ? touchdown.touchdowns : Array.isArray(evaluation?.touchdowns) ? evaluation.touchdowns : [];
  const hiddenDifferentRunwayMarkers = rawTouchdowns.length > markers.length;
  const maxX = Math.max(2200, Number(touchdown?.runwayLengthM || 0) / 2 + 250);
  const maxY = Math.max(120, Number(touchdown?.runwayWidthM || 0) * 1.2);
  const toX = (along: number) => 300 + Math.max(-maxX, Math.min(maxX, along || 0)) / maxX * 260;
  const toY = (lat: number) => 150 - Math.max(-maxY, Math.min(maxY, lat || 0)) / maxY * 80;
  const exitX = exitMarker ? toX(Number(exitMarker.alongM || 0)) : null;
  return (
    <div className="runway-card">
      <svg viewBox="0 0 600 300" role="img" aria-label="Runway touchdown and runway exit markers">
        <rect x="40" y="30" width="520" height="240" rx="18" className="runway-bg" />
        <rect x="80" y="130" width="440" height="40" rx="4" className="runway-strip" />
        <line x1="300" y1="135" x2="300" y2="165" className="runway-center" />
        <line x1="120" y1="150" x2="480" y2="150" className="runway-center dashed" />
        {exitX !== null && <g aria-label="Runway exit marker">
          <line x1={exitX} y1="130" x2={exitX} y2="170" className="runway-exit-outline" />
          <line x1={exitX} y1="130" x2={exitX} y2="170" className="runway-exit-line" />
        </g>}
        {markers.map((event: any, index: number) => {
          const projection = event.runwayTouchdown;
          const along = finiteNumber(projection?.alongM);
          const lateral = finiteNumber(projection?.lateralM);
          if (along === null || lateral === null) return null;
          const cx = toX(along);
          const cy = toY(lateral);
          const final = event.final || index === markers.length - 1;
          return <g key={`${event.ordinal || index}-${event.timestamp || ''}`} aria-label={`Touchdown ${event.ordinal || index + 1}`}>
            <circle cx={cx} cy={cy} r={final ? 10 : 8} className={final ? 'touchdown-dot' : 'touchdown-dot touchdown-dot-secondary'} />
            {markers.length > 1 && <text x={cx} y={cy - 14} textAnchor="middle" className="touchdown-index-label">{event.ordinal || index + 1}</text>}
          </g>;
        })}
        <text x="300" y="210" textAnchor="middle" className="runway-label">{touchdown?.airport || '-'} · RWY {touchdown?.runway || (touchdown?.runwayInside ? 'ANY' : '-')}</text>
        {hiddenDifferentRunwayMarkers && <text x="300" y="234" textAnchor="middle" className="runway-note">多跑道触地：图中仅显示最后一次</text>}
      </svg>
      <div className="landing-metrics">
        <span>{touchdown?.touchAndGo ? '平均下降率' : '接地下降率'} <b>{textOrDash(touchdown?.rateFpm, ' fpm')}</b></span>
        <span>{touchdown?.touchAndGo ? '平均过载' : '接地过载'} <b>{textOrDash(touchdown?.gForce, ' G')}</b></span>
        <span>最终接地地速 <b>{textOrDash(touchdown?.speedKt, ' kt')}</b></span>
        <span>接地次数 <b>{textOrDash(touchdown?.touchdownCount || evaluation?.touchdownCount || (rawTouchdowns.length || null))}</b></span>
        <span>中线偏差 <b>{textOrDash(touchdown?.runwayTouchdown?.lateralM, ' m')}</b></span>
        <span>离开跑道 <b>{exitMarker ? textOrDash(Math.round(Number(exitMarker.alongM || 0)), ' m') : '-'}</b></span>
        <span>跑道范围 <b>{touchdown?.runwayInside === false ? '否' : touchdown?.runwayInside === true ? '是' : '-'}</b></span>
        <span>判定来源 <b>{runwaySourceLabel(touchdown?.runwaySource)}</b></span>
        <span>SimConnect目录 <b>{touchdown?.runwayCatalogAvailable === true ? '有' : touchdown?.runwayCatalogAvailable === false ? '无' : '-'}</b></span>
        <span>ON ANY RUNWAY <b>{touchdown?.simconnectOnAnyRunway?.detected === true ? '是' : touchdown?.simconnectOnAnyRunway?.detected === false ? '否' : '-'}</b></span>
      </div>
      {rawTouchdowns.length > 1 && <div className="touchdown-list">
        <b>触地复飞记录</b>
        <div className="touchdown-list-grid">
          {rawTouchdowns.map((event: any, index: number) => <span key={`${event.ordinal || index}-${event.timestamp || ''}`} className={event.accident ? 'touchdown-list-item danger' : 'touchdown-list-item'}>
            #{event.ordinal || index + 1} {event.final ? '最终落地' : '触地复飞'} · {textOrDash(event.rateFpm, ' fpm')} · {textOrDash(event.gForce, ' G')} · RWY {event.runway || (event.runwayInside ? 'ANY' : event.nearestRunway || '-')}
          </span>)}
        </div>
      </div>}
    </div>
  );
}

function FlightMetricGrid({ actual }: { actual: MonitoringSession }) {
  const evaluation = actual.evaluation;
  const touchdown = evaluation?.touchdown;
  const aircraft = actual.aircraftIdentity || evaluation?.aircraft || {};
  return (
    <div className="flight-detail-grid">
      <div><b>计划航线</b><span>{actual.dep || actual.dispatch?.dep || '-'} → {actual.arr || actual.dispatch?.arr || '-'}</span></div>
      <div><b>实际起飞机场</b><span>{evaluation?.actualDep || actual.dep || '-'}</span></div>
      <div><b>实际降落机场</b><span>{evaluation?.actualArr || touchdown?.airport || actual.actualArr || actual.arr || '-'}</span></div>
      <div><b>飞机</b><span>{actual.aircraftRegistration || actual.dispatch?.aircraftRegistration || aircraft.registration || '-'}</span></div>
      <div><b>机型识别</b><span>{aircraft.atcModel || aircraft.atcType || aircraft.title || '-'}</span></div>
      <div><b>航班状态</b><span>{statusText(evaluation?.status || actual.status)}</span></div>
      <div><b>开车/开始</b><span>{fmtDate(actual.startedAt)}</span></div>
      <div><b>结束</b><span>{fmtDate(actual.endedAt)}</span></div>
      <div><b>轮挡时间</b><span>{fmtDuration(evaluation?.blockSeconds)}</span></div>
      <div><b>空中时间</b><span>{fmtDuration(evaluation?.airborneSeconds)}</span></div>
      <div><b>接地下降率</b><span>{textOrDash(touchdown?.rateFpm, ' fpm')}</span></div>
      <div><b>接地过载</b><span>{textOrDash(touchdown?.gForce, ' G')}</span></div>
    </div>
  );
}

function FlightDetail({ token, adminToken, session, onChanged, onBack, readOnly = false }: { token?: string; adminToken?: string; session: MonitoringSession | null; onChanged: () => Promise<void>; onBack: () => void; readOnly?: boolean }) {
  const [detail, setDetail] = useState<any>(null);
  const [category, setCategory] = useState('DIVERSION');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  async function loadDetail() {
    setDetail(null);
    if (!session?.sessionId) return;
    const loader = adminToken ? getMonitoringAdminFlight(adminToken, session.sessionId) : token ? getMonitoringFlight(token, session.sessionId) : Promise.resolve({ session });
    try { setDetail(await loader); } catch { /* keep the current list-level session as a fallback */ }
  }
  useEffect(() => { void loadDetail(); }, [session?.sessionId, token, adminToken]);
  const actual: MonitoringSession | null = detail?.session || session;
  if (!actual) return <section className="content-card"><h3>飞行记录详情</h3><p>请选择一条飞行记录。</p></section>;
  const adminReview = actual.evaluation?.adminReview;
  async function submitReport() {
    if (!token || !actual?.sessionId || !reason.trim()) return;
    setBusy(true);
    try { await reportMonitoringAbnormal(token, actual.sessionId, { category, reason }); setReason(''); await onChanged(); }
    finally { setBusy(false); }
  }
  return (
    <section className="content-card monitoring-detail-page">
      <div className="section-title-row detail-title-row">
        <div>
          <div className="detail-action-row"><button type="button" className="ghost-button" onClick={onBack}>← 返回飞行记录</button><button type="button" className="ghost-button" onClick={() => void loadDetail()}>重新加载本次数据</button></div>
          <h3>{actual.dispatch?.callsign || actual.dispatch?.flightNumber || actual.sessionId}</h3>
          <p>{actual.dispatch?.dep || actual.dep || '-'} → {actual.evaluation?.actualArr || actual.arr || actual.dispatch?.arr || '-'}</p>
        </div>
        <span className="score-pill">{actual.evaluation?.score ?? 0} pts · {statusText(actual.evaluation?.status)}</span>
      </div>

      <FlightMetricGrid actual={actual} />

      <div className="detail-section">
        <h4>跑道接地点与离开位置</h4>
        <RunwayView session={actual} />
      </div>

      {actual.evaluation?.status === 'ACCIDENT' && <div className="accident-box"><h4>事故判定</h4><p>本次签派已作废，不计入积分和时长。系统已保留全程记录用于管理员复核。</p><ul>{(actual.evaluation?.accidentReasons || []).map((r: any, idx: number) => <li key={idx}>{r.label || r.code}</li>)}</ul></div>}

      {adminReview && <div className="review-result-box"><h4>管理员复核结果</h4><p>{adminReview.note || '管理员已完成复核。'}</p><div className="landing-metrics"><span>结果 <b>{adminReview.outcome === 'APPROVED' ? '通过并入账' : adminReview.outcome === 'ACCIDENT' ? '事故作废' : '不计入成绩'}</b></span><span>入账积分 <b>{adminReview.appliedScore ?? 0}</b></span><span>入账时长 <b>{fmtDuration(adminReview.appliedFlightSeconds || 0)}</b></span><span>复核时间 <b>{fmtDate(adminReview.reviewedAt)}</b></span></div></div>}

      <div className="detail-section">
        <h4>高度 / 地速曲线</h4>
        <TelemetryChart session={actual} />
      </div>

      <div className="detail-section two-detail-cards">
        <div>
          <h4>评分细则</h4>
          <div className="score-list">
            {(actual.evaluation?.scoreItems || []).map((item: any) => <div key={item.code} className="score-row"><span>{item.label}</span><b className={item.points >= 0 ? 'positive' : 'negative'}>{item.points >= 0 ? '+' : ''}{item.points}</b></div>)}
            {(!actual.evaluation?.scoreItems || actual.evaluation.scoreItems.length === 0) && <div className="score-row"><span>暂无评分明细</span><b>-</b></div>}
          </div>
        </div>
        <div>
          <h4>高度 / 地速监控摘要</h4>
          <div className="telemetry-summary">
            <div><b>采样点</b><span>{actual.evaluation?.samplesCount ?? '-'}</span></div>
            <div><b>接地地速</b><span>{textOrDash(actual.evaluation?.touchdown?.speedKt, ' kt')}</span></div>
            <div><b>跑道</b><span>{actual.evaluation?.touchdown?.runway || (actual.evaluation?.touchdown?.runwayInside ? 'ANY' : '-')}</span></div>
            <div><b>跑道判定</b><span>{runwaySourceLabel(actual.evaluation?.touchdown?.runwaySource)}</span></div>
            <div><b>距机场中心</b><span>{textOrDash(actual.evaluation?.touchdown?.airportDistanceNm, ' NM')}</span></div>
          </div>
          <p className="muted-text">高度和地速曲线已根据客户端上传的采样记录生成；事故或异常不会删除原始监控证据。</p>
        </div>
      </div>

      {!readOnly && (
        <div className="report-box">
          <h4>异常情况报告</h4>
          <div className="form-grid compact-form">
            <label>类型<select value={category} onChange={e => setCategory(e.target.value)}><option value="DIVERSION">备降</option><option value="SOFTWARE_HARDWARE_FAILURE">软硬件故障</option><option value="AIRCRAFT_FAILURE">航空器故障</option><option value="OTHER">其他</option></select></label>
            <label className="wide">说明<textarea value={reason} onChange={e => setReason(e.target.value)} placeholder="请填写发生阶段、处置经过和原因。" /></label>
            <button type="button" onClick={submitReport} disabled={busy || !reason.trim()}>{busy ? '提交中…' : '提交给管理员'}</button>
          </div>
        </div>
      )}
      {readOnly && (
        <div className="report-box">
          <h4>管理员复核视图</h4>
          <p className="muted-text">当前以管理员身份查看完整飞行记录。普通用户仍只能查看自己的记录。</p>
        </div>
      )}
    </section>
  );
}

export default function MonitoringSuite({ token, adminToken, isAdminMode, user }: { token: string; adminToken: string; isAdminMode: boolean; user: any }) {
  const [tab, setTab] = useState<Tab>('profile');
  const [me, setMe] = useState<MonitoringMePayload | null>(null);
  const [admin, setAdmin] = useState<MonitoringAdminPayload | null>(null);
  const [selected, setSelected] = useState<MonitoringSession | null>(null);
  const [jumpIcao, setJumpIcao] = useState('ZSNJ');
  const [error, setError] = useState<string | null>(null);
  const sessions = useMemo(() => me?.sessions || [], [me]);
  async function load() {
    setError(null);
    try {
      const payload = await getMonitoringMe(token);
      setMe(payload);
      setSelected(current => {
        if (!payload.sessions?.length) return current;
        if (!current?.sessionId) return payload.sessions[0];
        return payload.sessions.find((item: MonitoringSession) => item.sessionId === current.sessionId) || current;
      });
      if (isAdminMode && adminToken) setAdmin(await getMonitoringAdmin(adminToken));
    } catch (err) { setError(err instanceof Error ? err.message : '监控数据加载失败'); }
  }
  useEffect(() => { void load(); }, [token, adminToken, isAdminMode]);
  const profile = me?.profile;
  const location = me?.location;
  async function handleDeleteOwnFlight(sessionId: string) {
    if (!window.confirm('从你的个人飞行记录中隐藏这条记录？隐藏后你将看不到它，但管理员仍然可以在管理员监控中查看。')) return;
    try {
      await deleteMonitoringFlight(token, sessionId);
      if (selected?.sessionId === sessionId) setSelected(null);
      await load();
    } catch (err) {
      window.alert(err instanceof Error ? err.message : '删除个人飞行记录失败');
    }
  }
  return (
    <div className="page-stack monitoring-suite">
      {error && <div className="toast error">{error}</div>}
      <section className="profile-header content-card monitoring-hero">
        <div className="rank-block"><Shoulder rankCode={profile?.rankCode} /><div><h2>{user.profile?.displayName || user.callsign || 'SKY 成员'}</h2><p>{profile?.rankName || '学员'} · {location?.label || location?.icao || 'ZSNJ'}</p></div></div>
        <div className="monitoring-stats compact"><span>积分 <b>{profile?.points ?? 0}</b></span><span>飞行时长 <b>{hours(profile?.totalFlightSeconds)}</b></span></div>
      </section>
      <div className="monitoring-tabs">
        {(['profile','flights','positions','rules'] as Tab[]).map(k => <button key={k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>{k === 'profile' ? '个人档案' : k === 'flights' ? '飞行记录' : k === 'positions' ? '位置系统' : '评分规则'}</button>)}
        {isAdminMode && <button className={tab === 'admin' ? 'active' : ''} onClick={() => setTab('admin')}>管理员监控</button>}
        <button className="ghost-button" onClick={() => void load()}>刷新</button>
      </div>
      {tab === 'profile' && <section className="content-card"><h3>我的运行资质</h3><div className="qualification-grid"><div><b>职级</b><span>{profile?.rankName || '学员'}</span></div><div><b>当前位置</b><span>{location?.status === 'IN_FLIGHT' ? '飞行中...' : location?.icao || 'ZSNJ'}</span></div><div><b>可执飞机型</b><span>{profile?.qualifications?.join(' / ') || '管理员未设置'}</span></div></div></section>}
      {tab === 'flights' && (
        <section className="content-card records-page">
          <div className="section-title-row"><div><h3>签派/监控记录</h3><p>点击任意记录进入飞行详情；删除只会从你的个人档案隐藏，管理员仍可查看。</p></div></div>
          <div className="table-wrap records-table-wrap">
            <table className="records-table"><thead><tr><th>航班</th><th>航线</th><th>状态</th><th>分数</th><th>落地</th><th>起飞时间</th><th>操作</th></tr></thead><tbody>
              {sessions.map(s => (
                <tr key={s.sessionId} onClick={() => { setSelected(s); setTab('flightDetail'); }} className={selected?.sessionId === s.sessionId ? 'selected-row clickable-row' : 'clickable-row'}>
                  <td>{s.dispatch?.callsign || s.dispatch?.flightNumber || s.sessionId}</td>
                  <td>{s.dep || s.dispatch?.dep} → {s.evaluation?.actualArr || s.arr || s.dispatch?.arr}</td>
                  <td>{statusText(s.evaluation?.status || s.status)}</td>
                  <td>{s.evaluation?.score ?? '-'}</td>
                  <td>{s.evaluation?.touchdown?.rateFpm ?? '-'} fpm / {s.evaluation?.touchdown?.gForce ?? '-'} G</td>
                  <td>{fmtDate(s.startedAt)}</td>
                  <td><div className="row-actions"><button type="button" onClick={(e) => { e.stopPropagation(); setSelected(s); setTab('flightDetail'); }}>查看</button><button type="button" className="danger-button small" onClick={(e) => { e.stopPropagation(); void handleDeleteOwnFlight(s.sessionId); }}>删除</button></div></td>
                </tr>
              ))}
              {sessions.length === 0 && <tr><td colSpan={7}>还没有监控记录。</td></tr>}
            </tbody></table>
          </div>
        </section>
      )}
      {tab === 'flightDetail' && <FlightDetail token={token} session={selected} onChanged={load} onBack={() => setTab('flights')} />}
      {tab === 'positions' && <section className="content-card"><h3>位置系统</h3><p>玩家登录后默认位于 ZSNJ。玩家只能 Jumpseat 自己的位置，飞机位置只能由管理员移动。</p><div className="form-grid compact-form"><label>我的 Jumpseat 机场 ICAO<input value={jumpIcao} onChange={e => setJumpIcao(e.target.value.toUpperCase())} /></label><button type="button" onClick={async () => { await jumpseatMe(token, jumpIcao); await load(); }}>移动我的位置</button></div><div className="position-card position-card-spaced"><b>当前玩家位置</b><span>{location?.status === 'IN_FLIGHT' ? '飞行中...' : location?.icao || 'ZSNJ'}</span></div></section>}
      {tab === 'rules' && <section className="content-card"><h3>评分规则</h3><div className="rule-grid"><div><h4>基础项目</h4><p>航班执飞 +100；正常开车 +20；正常关车 +20；起飞襟翼正确 +20；停机襟翼未收回 -20。</p></div><div><h4>接地质量</h4><p>Butter / Perfect 最高 +100，Good +80，Hard +50，Very Hard +20，超过 -500 fpm 记为严重重着陆并进入人工复核。</p></div><div><h4>飞行时长</h4><p>按飞行时长梯度从 40 到 330 分；11-12 小时为 +280，超过 12 小时为 +330。</p></div></div></section>}
      {tab === 'admin' && isAdminMode && <AdminMonitoringPanel admin={admin} adminToken={adminToken} onReload={load} />}
    </div>
  );
}

function AdminMonitoringPanel({ admin, adminToken, onReload }: { admin: MonitoringAdminPayload | null; adminToken: string; onReload: () => Promise<void> }) {
  const [editing, setEditing] = useState<Record<string, any>>({});
  const [aircraftIcao, setAircraftIcao] = useState<Record<string, string>>({});
  const [qualificationText, setQualificationText] = useState<Record<string, string>>({});
  const [reviewSessionId, setReviewSessionId] = useState<string | null>(null);
  if (!admin) return <section className="content-card"><p>管理员数据加载中。</p></section>;
  if (reviewSessionId) return <AdminFlightReview adminToken={adminToken} sessionId={reviewSessionId} admin={admin} onBack={() => setReviewSessionId(null)} onSaved={onReload} />;

  const pendingReports = admin.reports.filter((r: any) => String(r.status || '').toUpperCase() === 'PENDING');
  const reviewSessions = admin.sessions.filter(s => ['MANUAL_REVIEW', 'ACCIDENT', 'FAILED'].includes(String(s.evaluation?.status || '').toUpperCase()));
  const pendingSessionIds = new Set<string>();
  const pendingRows = [
    ...pendingReports.map((report: any) => {
      const session = admin.sessions.find(s => s.sessionId === report.sessionId);
      if (report.sessionId) pendingSessionIds.add(String(report.sessionId));
      return { key: report.id, report, session };
    }),
    ...reviewSessions.filter(session => !pendingSessionIds.has(session.sessionId)).map(session => ({ key: session.sessionId, report: null, session }))
  ];
  async function handleAdminDeleteFlight(sessionId: string) {
    if (!window.confirm('确认永久删除这条飞行记录？删除后管理员和成员都将看不到，相关异常报告也会一并移除。')) return;
    try {
      await adminDeleteMonitoringFlight(adminToken, sessionId);
      if (reviewSessionId === sessionId) setReviewSessionId(null);
      await onReload();
    } catch (err) {
      window.alert(err instanceof Error ? err.message : '管理员删除飞行记录失败');
    }
  }

  return <div className="page-stack">
    <section className="content-card">
      <div className="section-title-row"><div><h3>管理员复核队列</h3><p>只有管理员模式可以打开这些飞行记录；普通成员只能查看自己的记录。</p></div><button type="button" className="ghost-button" onClick={() => void onReload()}>刷新</button></div>
      <div className="table-wrap records-table-wrap"><table className="records-table"><thead><tr><th>航班</th><th>成员</th><th>状态</th><th>分数</th><th>原因</th><th>操作</th></tr></thead><tbody>
        {pendingRows.map(row => {
          const session = row.session as any;
          const user = admin.users.find(u => u.id === (session?.userId || row.report?.userId));
          const sessionId = session?.sessionId || row.report?.sessionId;
          return <tr key={row.key}><td>{session?.dispatch?.callsign || session?.dispatch?.flightNumber || sessionId || '-'}</td><td>{user?.profile?.displayName || user?.callsign || session?.pilot?.callsign || '-'}</td><td>{statusText(session?.evaluation?.status || row.report?.status)}</td><td>{session?.evaluation?.score ?? '-'}</td><td>{row.report?.reason || session?.evaluation?.accidentReasons?.map((r: any) => r.label || r.code).join('；') || '-'}</td><td><button type="button" disabled={!sessionId} onClick={() => setReviewSessionId(String(sessionId))}>打开复核</button></td></tr>;
        })}
        {pendingRows.length === 0 && <tr><td colSpan={6}>暂无需要管理员复核的记录。</td></tr>}
      </tbody></table></div>
    </section>

    <section className="content-card">
      <h3>全部飞行记录</h3>
      <div className="table-wrap records-table-wrap"><table className="records-table"><thead><tr><th>航班</th><th>成员</th><th>航线</th><th>状态</th><th>分数</th><th>起飞时间</th><th>操作</th></tr></thead><tbody>
        {admin.sessions.map(s => {
          const user = admin.users.find(u => u.id === s.userId);
          return <tr key={s.sessionId} className="clickable-row" onClick={() => setReviewSessionId(s.sessionId)}><td>{s.dispatch?.callsign || s.dispatch?.flightNumber || s.sessionId}</td><td>{user?.profile?.displayName || user?.callsign || s.userId || '-'}</td><td>{s.dep || s.dispatch?.dep || '-'} → {s.evaluation?.actualArr || s.arr || s.dispatch?.arr || '-'}</td><td>{statusText(s.evaluation?.status || s.status)}</td><td>{s.evaluation?.score ?? '-'}</td><td>{fmtDate(s.startedAt)}</td><td><div className="row-actions"><button type="button" onClick={(e) => { e.stopPropagation(); setReviewSessionId(s.sessionId); }}>查看</button><button type="button" className="danger-button small" onClick={(e) => { e.stopPropagation(); void handleAdminDeleteFlight(s.sessionId); }}>删除</button></div></td></tr>;
        })}
        {admin.sessions.length === 0 && <tr><td colSpan={7}>暂无飞行记录。</td></tr>}
      </tbody></table></div>
    </section>

    <section className="content-card"><h3>成员职级 / 机型资质</h3><div className="table-wrap"><table><thead><tr><th>成员</th><th>当前位置</th><th>职级</th><th>积分</th><th>有效时长</th><th>机型资质</th><th>保存</th></tr></thead><tbody>{admin.users.map(u => { const p = admin.profiles[u.id] || {}; const draft = editing[u.id] || p; return <tr key={u.id}><td>{u.profile?.displayName || u.callsign || u.id}</td><td>{admin.userLocations[u.id]?.status === 'IN_FLIGHT' ? '飞行中...' : admin.userLocations[u.id]?.icao || 'ZSNJ'}</td><td><select value={draft.rankCode || 'CADET'} onChange={e => setEditing({ ...editing, [u.id]: { ...draft, rankCode: e.target.value, rankName: rankNames[e.target.value] } })}>{Object.entries(rankNames).map(([code, name]) => <option key={code} value={code}>{name}</option>)}</select></td><td><input type="number" value={draft.points ?? 0} onChange={e => setEditing({ ...editing, [u.id]: { ...draft, points: Number(e.target.value) } })} /></td><td>{hours(draft.totalFlightSeconds || 0)}</td><td><input value={qualificationText[u.id] ?? (draft.qualifications || []).join(',')} onChange={e => setQualificationText({ ...qualificationText, [u.id]: e.target.value })} placeholder="B738,A320" /></td><td><button onClick={async () => { const payload = { ...(editing[u.id] || p), qualifications: parseQualificationText(qualificationText[u.id] ?? (draft.qualifications || []).join(',')) }; await updateMonitoringUser(adminToken, u.id, payload); setQualificationText(previous => { const next = { ...previous }; delete next[u.id]; return next; }); await onReload(); }}>保存</button></td></tr>; })}</tbody></table></div></section>

    <section className="content-card"><h3>飞机位置管理</h3><div className="table-wrap"><table><thead><tr><th>飞机</th><th>当前位置</th><th>管理员 Jumpseat</th></tr></thead><tbody>{admin.fleet.map(ac => { const reg = ac.registration; return <tr key={reg}><td>{reg} · {ac.aircraftModel?.code || ac.aircraftModelCode || '-'}</td><td>{admin.aircraftLocations[reg]?.status === 'IN_FLIGHT' ? '飞行中...' : admin.aircraftLocations[reg]?.icao || 'ZSNJ'}</td><td><input value={aircraftIcao[reg] || ''} onChange={e => setAircraftIcao({ ...aircraftIcao, [reg]: e.target.value.toUpperCase() })} placeholder="ZSPD" /><button onClick={async () => { await jumpseatAircraft(adminToken, reg, aircraftIcao[reg] || 'ZSNJ'); await onReload(); }}>移动飞机</button></td></tr>; })}</tbody></table></div></section>
  </div>;
}

function AdminFlightReview({ adminToken, sessionId, admin, onBack, onSaved }: { adminToken: string; sessionId: string; admin: MonitoringAdminPayload; onBack: () => void; onSaved: () => Promise<void> }) {
  const [detail, setDetail] = useState<any>(null);
  const [draft, setDraft] = useState({ outcome: 'APPROVED', adjustedScore: 0, adjustedHours: 0, note: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function loadDetail() {
    setError(null);
    try {
      const payload = await getMonitoringAdminFlight(adminToken, sessionId);
      const actual = payload.session as MonitoringSession;
      const review = actual.evaluation?.adminReview || actual.adminReview || {};
      setDetail(payload);
      setDraft({
        outcome: review.outcome || (actual.evaluation?.noCredit ? 'NO_CREDIT' : 'APPROVED'),
        adjustedScore: Number(review.adjustedScore ?? actual.evaluation?.score ?? 0),
        adjustedHours: Number(((review.adjustedFlightSeconds ?? actual.evaluation?.blockSeconds ?? 0) / 3600).toFixed(2)),
        note: review.note || ''
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : '读取管理员飞行详情失败');
    }
  }
  useEffect(() => { void loadDetail(); }, [adminToken, sessionId]);
  const actual: MonitoringSession | null = detail?.session || null;
  const pilot = actual ? admin.users.find(u => u.id === actual.userId) : null;
  async function submitReview() {
    if (!actual?.sessionId) return;
    setBusy(true);
    setError(null);
    try {
      await adminReviewMonitoringFlight(adminToken, actual.sessionId, {
        outcome: draft.outcome,
        adjustedScore: Number(draft.adjustedScore || 0),
        adjustedFlightSeconds: Math.max(0, Math.round(Number(draft.adjustedHours || 0) * 3600)),
        note: draft.note,
        noCredit: draft.outcome !== 'APPROVED'
      });
      await loadDetail();
      await onSaved();
      window.alert('复核结果已提交，成员档案中的积分和有效时长已更新。');
    } catch (err) {
      setError(err instanceof Error ? err.message : '提交复核失败');
    } finally {
      setBusy(false);
    }
  }
  if (!actual) return <section className="content-card"><button type="button" className="ghost-button" onClick={onBack}>← 返回管理员监控</button>{error ? <p className="error-text">{error}</p> : <p>正在读取飞行记录。</p>}</section>;
  return <div className="page-stack admin-review-page">
    {error && <div className="toast error">{error}</div>}
    <section className="content-card monitoring-detail-page">
      <div className="section-title-row detail-title-row">
        <div><button type="button" className="ghost-button" onClick={onBack}>← 返回管理员监控</button><h3>管理员复核：{actual.dispatch?.callsign || actual.dispatch?.flightNumber || actual.sessionId}</h3><p>{pilot?.profile?.displayName || pilot?.callsign || actual.userId || '-'} · {actual.dispatch?.dep || actual.dep || '-'} → {actual.evaluation?.actualArr || actual.arr || actual.dispatch?.arr || '-'}</p></div>
        <span className="score-pill">{actual.evaluation?.score ?? 0} pts · {statusText(actual.evaluation?.status)}</span>
      </div>
      <FlightMetricGrid actual={actual} />
      <div className="detail-section"><h4>跑道接地点与离开位置</h4><RunwayView session={actual} /></div>
      {(actual.evaluation?.accidentReasons || []).length ? <div className="accident-box"><h4>系统判定 / 复核原因</h4><ul>{(actual.evaluation?.accidentReasons || []).map((r: any, idx: number) => <li key={idx}>{r.label || r.code}</li>)}</ul></div> : null}
      <div className="detail-section"><h4>高度 / 地速曲线</h4><TelemetryChart session={actual} /></div>
      <div className="detail-section two-detail-cards"><div><h4>评分细则</h4><div className="score-list">{(actual.evaluation?.scoreItems || []).map((item: any) => <div key={item.code} className="score-row"><span>{item.label}</span><b className={item.points >= 0 ? 'positive' : 'negative'}>{item.points >= 0 ? '+' : ''}{item.points}</b></div>)}</div></div><div><h4>异常报告</h4><div className="mini-list">{(detail?.reports || []).map((r: any) => <div key={r.id}><strong>{r.category}</strong><span>{r.reason}</span><em>{r.status}</em></div>)}{(!detail?.reports || detail.reports.length === 0) && <p className="muted-text">没有成员提交的异常报告。</p>}</div></div></div>
    </section>
    <section className="content-card review-submit-card">
      <h3>提交复核结果给成员</h3>
      <div className="form-grid">
        <label>复核结论<select value={draft.outcome} onChange={e => setDraft({ ...draft, outcome: e.target.value })}><option value="APPROVED">通过并计入积分/时长</option><option value="NO_CREDIT">不计入积分/时长</option><option value="ACCIDENT">事故作废</option></select></label>
        <label>最终积分<input type="number" min="0" max="1000" value={draft.adjustedScore} onChange={e => setDraft({ ...draft, adjustedScore: Number(e.target.value) })} /></label>
        <label>有效飞行时长（小时）<input type="number" min="0" step="0.1" value={draft.adjustedHours} onChange={e => setDraft({ ...draft, adjustedHours: Number(e.target.value) })} /></label>
        <label className="wide">复核说明<textarea value={draft.note} onChange={e => setDraft({ ...draft, note: e.target.value })} placeholder="写明是否接受异常报告、调整依据、最终处理结果。" /></label>
        <button type="button" onClick={() => void submitReview()} disabled={busy}>{busy ? '提交中…' : '提交复核结果给成员'}</button>
      </div>
      <p className="muted-text">提交后会写入该飞行记录，并按最终结论更新成员档案。再次提交同一记录时，系统会按差额修正，避免重复加分或重复累计时长。</p>
    </section>
  </div>;
}
