import type { MonitoringCompleteRequest, MonitoringSample, MonitoringEvent } from './monitoringApiTypes.js';

export interface MonitoringViolation {
  code: string;
  severity: 'WARN' | 'ERROR';
  message: string;
  at?: string;
  data?: unknown;
}

export interface MonitoringEvaluation {
  passed: boolean;
  score: number;
  violations: MonitoringViolation[];
}

function numberValue(value: unknown): number | null {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function flapsAreNotRetracted(sample: MonitoringSample): boolean {
  const handle = numberValue(sample.flapsHandleIndex);
  const left = numberValue(sample.flapsLeftPercent);
  const right = numberValue(sample.flapsRightPercent);
  if (handle !== null && handle > 0) return true;
  if (left !== null && left > 0.5) return true;
  if (right !== null && right > 0.5) return true;
  return false;
}

export function evaluateMonitoringUpload(upload: MonitoringCompleteRequest): MonitoringEvaluation {
  const violations: MonitoringViolation[] = [];
  const samples = Array.isArray(upload.samples) ? upload.samples : [];
  for (const sample of samples.filter(sample => sample.phase === 'TAKEOFF' || sample.phase === 'LANDING')) {
    if (!flapsAreNotRetracted(sample)) {
      violations.push({
        code: 'FLAPS_RETRACTED_IN_TAKEOFF_OR_LANDING',
        severity: 'ERROR',
        message: `起飞/降落阶段襟翼处于收起位：${sample.phase}`,
        at: sample.at,
        data: { phase: sample.phase, flapsHandleIndex: sample.flapsHandleIndex, flapsLeftPercent: sample.flapsLeftPercent, flapsRightPercent: sample.flapsRightPercent }
      });
    }
  }
  if (!upload.summary?.engineShutdownConfirmed) {
    violations.push({ code: 'ENGINE_SHUTDOWN_NOT_CONFIRMED', severity: 'WARN', message: '结束航班时没有确认落地后关车。' });
  }
  const errors = violations.filter(v => v.severity === 'ERROR').length;
  const warnings = violations.filter(v => v.severity === 'WARN').length;
  return { passed: errors === 0, score: Math.max(0, 100 - errors * 20 - warnings * 5), violations };
}

export function eventsFromEvaluation(evaluation: MonitoringEvaluation): MonitoringEvent[] {
  const now = new Date().toISOString();
  return evaluation.violations.map(violation => ({
    at: violation.at || now,
    type: violation.code,
    severity: violation.severity,
    message: violation.message,
    data: violation.data
  }));
}
