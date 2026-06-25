import fs from 'node:fs';
import path from 'node:path';
import type { ActiveFlight, DispatchRecord, LocalDatabase, TelemetryPoint } from './types.js';

function createEmptyDatabase(): LocalDatabase {
  return {
    meta: {
      schemaVersion: 1,
      updatedAt: new Date().toISOString()
    },
    dispatches: [],
    activeFlightSnapshots: [],
    telemetry: []
  };
}

export class JsonDatabase {
  private state: LocalDatabase = createEmptyDatabase();

  constructor(private readonly filePath: string) {}

  load(): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });

    if (!fs.existsSync(this.filePath)) {
      this.save();
      return;
    }

    try {
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<LocalDatabase>;
      this.state = {
        meta: {
          schemaVersion: 1,
          updatedAt: parsed.meta?.updatedAt || new Date().toISOString()
        },
        dispatches: Array.isArray(parsed.dispatches) ? parsed.dispatches : [],
        activeFlightSnapshots: Array.isArray(parsed.activeFlightSnapshots) ? parsed.activeFlightSnapshots : [],
        telemetry: Array.isArray(parsed.telemetry) ? parsed.telemetry.slice(-5000) : []
      };
    } catch (error) {
      const backup = `${this.filePath}.broken-${Date.now()}`;
      fs.renameSync(this.filePath, backup);
      this.state = createEmptyDatabase();
      this.save();
      console.warn(`Local database was invalid. Backed up to ${backup}.`, error);
    }
  }

  save(): void {
    this.state.meta.updatedAt = new Date().toISOString();
    const tempFile = `${this.filePath}.tmp`;
    fs.writeFileSync(tempFile, JSON.stringify(this.state, null, 2), 'utf8');
    fs.renameSync(tempFile, this.filePath);
  }

  listDispatches(): DispatchRecord[] {
    return [...this.state.dispatches].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  upsertDispatch(record: DispatchRecord): DispatchRecord {
    const index = this.state.dispatches.findIndex(item => item.id === record.id);
    if (index >= 0) this.state.dispatches[index] = record;
    else this.state.dispatches.push(record);
    this.save();
    return record;
  }

  removeDispatch(id: string): boolean {
    const key = String(id || '').trim().toUpperCase();
    if (!key) return false;
    const before = this.state.dispatches.length;
    this.state.dispatches = this.state.dispatches.filter(item => {
      const candidates = [item.id, (item as any).dbId, item.callsign, (item as any).flightNumber].map(value => String(value || '').trim().toUpperCase());
      return !candidates.includes(key);
    });
    const removed = this.state.dispatches.length !== before;
    if (removed) this.save();
    return removed;
  }

  appendTelemetry(point: TelemetryPoint): void {
    this.state.telemetry.push(point);
    this.state.telemetry = this.state.telemetry.slice(-5000);
    this.save();
  }

  upsertActiveFlightSnapshot(flight: ActiveFlight): void {
    const index = this.state.activeFlightSnapshots.findIndex(item => item.id === flight.id);
    if (index >= 0) this.state.activeFlightSnapshots[index] = flight;
    else this.state.activeFlightSnapshots.push(flight);
    this.save();
  }

  removeActiveFlightSnapshot(id: string): void {
    const before = this.state.activeFlightSnapshots.length;
    this.state.activeFlightSnapshots = this.state.activeFlightSnapshots.filter(item => item.id !== id);
    if (this.state.activeFlightSnapshots.length !== before) this.save();
  }

  listActiveFlightSnapshots(): ActiveFlight[] {
    return [...this.state.activeFlightSnapshots];
  }
}
