import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ActiveFlight } from './types';

declare global {
  interface Window {
    L?: any;
    __SKYBRIDGE_MSFS_LEAFLET__?: Promise<any>;
  }
}

const LEAFLET_CSS_URL = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
const LEAFLET_JS_URL = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
const DEFAULT_CENTER: [number, number] = [31.742, 118.862];

export default function LeafletFlightMap({ flights }: { flights: ActiveFlight[] }) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<any>(null);
  const layerRef = useRef<any>(null);
  const didInitialFitRef = useRef(false);
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');

  const validFlights = useMemo(
    () => flights.filter(flight => Number.isFinite(flight.lat) && Number.isFinite(flight.lon)),
    [flights]
  );

  useEffect(() => {
    let cancelled = false;

    loadLeaflet()
      .then(L => {
        if (cancelled || !containerRef.current || mapRef.current) return;

        const map = L.map(containerRef.current, {
          center: DEFAULT_CENTER,
          zoom: 5,
          minZoom: 3,
          maxZoom: 18,
          scrollWheelZoom: true
        });

        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          maxZoom: 19,
          attribution: '&copy; OpenStreetMap contributors'
        }).addTo(map);

        mapRef.current = map;
        layerRef.current = L.layerGroup().addTo(map);
        setStatus('ready');
        window.setTimeout(() => map.invalidateSize(), 80);
      })
      .catch(() => setStatus('failed'));

    return () => {
      cancelled = true;
    };
  }, []);

  const focusAllFlights = useCallback((animate = true) => {
    if (status !== 'ready' || !mapRef.current || validFlights.length === 0) return;

    const positions = validFlights.map(flight => [flight.lat, flight.lon] as [number, number]);

    if (positions.length > 1) {
      mapRef.current.fitBounds(positions, { padding: [52, 52], maxZoom: 8, animate });
      return;
    }

    mapRef.current.setView(positions[0], Math.max(mapRef.current.getZoom() || 7, 8), { animate });
  }, [status, validFlights]);

  useEffect(() => {
    if (status !== 'ready' || !window.L || !mapRef.current || !layerRef.current) return;

    const L = window.L;
    const layer = layerRef.current;
    layer.clearLayers();

    for (const flight of validFlights) {
      const trail = flight.trail
        .filter(point => Number.isFinite(point.lat) && Number.isFinite(point.lon))
        .map(point => [point.lat, point.lon] as [number, number]);

      if (trail.length > 1) {
        L.polyline(trail, { weight: 3, opacity: 0.78 }).addTo(layer);
      }

      const position: [number, number] = [flight.lat, flight.lon];
      const headingDeg = normalizeHeading(flight.headingDeg);

      const marker = L.marker(position, {
        icon: L.divIcon({
          className: 'flight-div-icon',
          html: `<div class="flight-marker-wrap">
            <div class="flight-plane" style="transform: rotate(${headingDeg}deg)">${planeSvg()}</div>
            <div class="flight-map-label"><strong>${escapeHtml(flight.callsign)}</strong><span>${Math.round(flight.altitudeFt).toLocaleString()} ft · ${Math.round(flight.groundSpeedKt)} kt</span></div>
          </div>`,
          iconSize: [156, 46],
          iconAnchor: [18, 18]
        })
      });

      marker.bindPopup(`
        <strong>${escapeHtml(flight.callsign)}</strong><br/>
        ${escapeHtml(flight.dep || '----')} → ${escapeHtml(flight.arr || '----')}<br/>
        ${Math.round(flight.altitudeFt).toLocaleString()} ft · ${Math.round(flight.groundSpeedKt)} kt<br/>
        航向 ${Math.round(headingDeg)}° · ${escapeHtml(flight.phase)} · ${new Date(flight.updatedAt).toLocaleTimeString()}
      `);
      marker.addTo(layer);
    }
  }, [status, validFlights]);

  useEffect(() => {
    if (didInitialFitRef.current || status !== 'ready' || validFlights.length === 0) return;
    didInitialFitRef.current = true;
    window.setTimeout(() => focusAllFlights(false), 120);
  }, [focusAllFlights, status, validFlights.length]);

  return (
    <div className="map-stack">
      <div className="map-frame">
        <div ref={containerRef} className="leaflet-flight-map" />
        {status === 'loading' && <div className="map-overlay">正在加载在线地图…</div>}
        {status === 'failed' && (
          <div className="map-overlay map-overlay-error">
            在线地图加载失败。请检查网络连接；航班列表和运行数据仍可继续查看。
          </div>
        )}
        {status === 'ready' && validFlights.length === 0 && (
          <div className="map-overlay map-overlay-hint">暂无活动航班。接入 ACARS 数据后将显示在地图上。</div>
        )}
      </div>
      <div className="map-toolbar">
        <button
          type="button"
          className="map-focus-button"
          onClick={() => focusAllFlights(true)}
          disabled={status !== 'ready' || validFlights.length === 0}
          title="缩放显示所有活动航班"
        >
          <span aria-hidden="true" className="map-focus-icon">⌖</span>
          缩放到全部航班
        </button>
        <span className="map-toolbar-hint">地图不会随航班更新自动缩放，可自由查看单架飞机。</span>
      </div>
    </div>
  );
}

function loadLeaflet(): Promise<any> {
  if (window.L) return Promise.resolve(window.L);
  if (window.__SKYBRIDGE_MSFS_LEAFLET__) return window.__SKYBRIDGE_MSFS_LEAFLET__;

  window.__SKYBRIDGE_MSFS_LEAFLET__ = new Promise((resolve, reject) => {
    if (!document.querySelector(`link[href="${LEAFLET_CSS_URL}"]`)) {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = LEAFLET_CSS_URL;
      document.head.appendChild(link);
    }

    const existing = document.querySelector<HTMLScriptElement>(`script[src="${LEAFLET_JS_URL}"]`);
    if (existing) {
      existing.addEventListener('load', () => resolve(window.L));
      existing.addEventListener('error', reject);
      return;
    }

    const script = document.createElement('script');
    script.src = LEAFLET_JS_URL;
    script.async = true;
    script.onload = () => window.L ? resolve(window.L) : reject(new Error('Leaflet global was not created'));
    script.onerror = reject;
    document.head.appendChild(script);
  });

  return window.__SKYBRIDGE_MSFS_LEAFLET__;
}


function normalizeHeading(value: number | undefined): number {
  if (!Number.isFinite(value)) return 0;
  return ((Number(value) % 360) + 360) % 360;
}

function planeSvg(): string {
  return `<svg class="flight-plane-svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false">
    <path class="flight-plane-body" d="M32 3C34.8 5.8 36.6 10.9 36.6 18.3V25.6L58.6 37.3C60.7 38.4 61.2 41.1 59.8 43L38.2 37.7V48.7L48.6 56.2C49.5 56.8 49.9 57.8 49.9 58.9V60.8L34.4 56.8C33.6 57.5 30.4 57.5 29.6 56.8L14.1 60.8V58.9C14.1 57.8 14.5 56.8 15.4 56.2L25.8 48.7V37.7L4.2 43C2.8 41.1 3.3 38.4 5.4 37.3L27.4 25.6V18.3C27.4 10.9 29.2 5.8 32 3Z" />
  </svg>`;
}

function escapeHtml(value: string): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}
