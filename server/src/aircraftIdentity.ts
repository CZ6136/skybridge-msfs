export interface MsfsAircraftIdentity {
  title?: string | null;
  atcType?: string | null;
  atcModel?: string | null;
  typeDesignator?: string | null;
}

export interface AircraftModelLike {
  code?: string | null;
  icaoType?: string | null;
  name?: string | null;
  msfsAtcType?: string | null;
  msfsAtcModel?: string | null;
  msfsAliases?: unknown;
  msfsTitlePatterns?: unknown;
}

const FALLBACK_AIRCRAFT_ALIASES: Array<{ code: string; aliases: string[] }> = [
  // Strict fallback only: include exact ICAO codes and clearly equivalent textual forms.
  // Do not map generic/nearby variants such as B737 -> B738 or B773 -> B77W.
  { code: 'B738', aliases: ['B738', '737800', '737-800', 'BOEING737800', 'PMDG737800'] },
  { code: 'B77W', aliases: ['B77W', '777300ER', '777-300ER', 'B777300ER', 'BOEING777300ER'] },
  { code: 'B773', aliases: ['B773', '777300', '777-300', 'B777300', 'BOEING777300'] },
  { code: 'B737', aliases: ['B737', '737700', '737-700', 'B737700', 'BOEING737700'] },
  { code: 'B739', aliases: ['B739', '737900', '737-900', 'B737900', 'BOEING737900'] },
  { code: 'B38M', aliases: ['B38M', '737MAX8', '737-8MAX', '737MAX'] },
  { code: 'B39M', aliases: ['B39M', '737MAX9', '737-9MAX'] },
  { code: 'B772', aliases: ['B772', '777200', '777-200', 'B777200', 'BOEING777200'] },
  { code: 'B789', aliases: ['B789', '787900', '787-9', 'B787900', 'BOEING787900'] },
  { code: 'B788', aliases: ['B788', '787800', '787-8', 'B787800', 'BOEING787800'] },
  { code: 'A20N', aliases: ['A20N', 'A320NEO', 'A320-NEO'] },
  { code: 'A21N', aliases: ['A21N', 'A321NEO', 'A321-NEO'] },
  { code: 'A320', aliases: ['A320', 'A320CEO', 'FBWA320'] },
  { code: 'A321', aliases: ['A321', 'A321CEO'] },
  { code: 'A319', aliases: ['A319'] },
  { code: 'A333', aliases: ['A333', 'A330300', 'A330-300'] },
  { code: 'A332', aliases: ['A332', 'A330200', 'A330-200'] },
  { code: 'A359', aliases: ['A359', 'A350900', 'A350-900'] },
  { code: 'C172', aliases: ['C172', '172SP', 'CESSNA172'] }
];

export function normalizeAircraftCode(value: unknown): string {
  return String(value ?? '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function looseText(value: unknown): string {
  return normalizeAircraftCode(value);
}

function stringArray(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(item => String(item ?? '').trim()).filter(Boolean);
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return [];
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) return parsed.map(item => String(item ?? '').trim()).filter(Boolean);
    } catch {
      // Continue with delimiter parsing.
    }
    return trimmed.split(/[\n,，、;；]+/).map(item => item.trim()).filter(Boolean);
  }
  return [];
}

function uniqueNormalized(values: unknown[]): string[] {
  return Array.from(new Set(values.map(normalizeAircraftCode).filter(Boolean)));
}

function configuredTokens(model: AircraftModelLike): string[] {
  return uniqueNormalized([
    model.code,
    model.icaoType,
    model.msfsAtcType,
    model.msfsAtcModel,
    ...stringArray(model.msfsAliases)
  ]);
}

function configuredTitlePatterns(model: AircraftModelLike): string[] {
  return uniqueNormalized([
    model.name,
    ...stringArray(model.msfsTitlePatterns)
  ]);
}

export function validateAircraftCode(value: unknown): { ok: boolean; normalized: string; warnings: string[] } {
  const normalized = normalizeAircraftCode(value);
  const warnings: string[] = [];
  if (!normalized) warnings.push('机型代码不能为空。');
  if (normalized && !/^[A-Z0-9]{2,8}$/.test(normalized)) {
    warnings.push(`机型代码 ${normalized} 不是推荐的 2-8 位大写字母数字格式；请使用 ICAO 机型代码，例如 B738、A320、B77W。`);
  }
  return { ok: warnings.length === 0, normalized, warnings };
}

export function normalizeMsfsIdentity(identity: MsfsAircraftIdentity): Required<MsfsAircraftIdentity> {
  return {
    title: String(identity.title || '').trim(),
    atcType: String(identity.atcType || '').trim().toUpperCase(),
    atcModel: String(identity.atcModel || '').trim().toUpperCase(),
    typeDesignator: String(identity.typeDesignator || '').trim().toUpperCase()
  };
}

export function knownAircraftCode(value: unknown): string {
  const raw = looseText(value);
  if (!raw) return '';
  for (const entry of FALLBACK_AIRCRAFT_ALIASES) {
    if (entry.aliases.map(looseText).some(alias => alias && raw.includes(alias))) return entry.code;
  }
  return raw;
}

export function aircraftModelMatchesMsfs(model: AircraftModelLike, identityInput: MsfsAircraftIdentity): boolean {
  const identity = normalizeMsfsIdentity(identityInput || {});
  const expectedTokens = configuredTokens(model);
  if (!expectedTokens.length) return false;

  const observedCodes = uniqueNormalized([identity.atcType, identity.atcModel, identity.typeDesignator]);
  if (expectedTokens.some(code => observedCodes.includes(code))) return true;

  const normalizedTitle = looseText(identity.title);
  if (normalizedTitle && expectedTokens.some(code => normalizedTitle.includes(code))) return true;

  const titlePatterns = configuredTitlePatterns(model);
  if (normalizedTitle && titlePatterns.some(pattern => normalizedTitle.includes(pattern))) return true;

  const fallbackCode = knownAircraftCode(`${identity.atcModel} ${identity.atcType} ${identity.typeDesignator} ${identity.title}`);
  const modelCode = normalizeAircraftCode(model.code || model.icaoType);
  return Boolean(modelCode && fallbackCode && fallbackCode === modelCode);
}

export function resolveMsfsAircraftCode(identityInput: MsfsAircraftIdentity, models: AircraftModelLike[] = []): string {
  const identity = normalizeMsfsIdentity(identityInput || {});
  for (const model of models) {
    if (aircraftModelMatchesMsfs(model, identity)) {
      return normalizeAircraftCode(model.code || model.icaoType || '');
    }
  }
  return knownAircraftCode(`${identity.atcModel} ${identity.atcType} ${identity.typeDesignator} ${identity.title}`);
}

export function buildAircraftMismatchMessage(model: AircraftModelLike, identityInput: MsfsAircraftIdentity, resolvedCode?: string): string {
  const identity = normalizeMsfsIdentity(identityInput || {});
  const expected = model.code || model.icaoType || model.name || '(未配置机型)';
  const aliases = stringArray(model.msfsAliases).join(', ');
  const patterns = stringArray(model.msfsTitlePatterns).join(', ');
  return [
    '当前 MSFS 加载机型与签派机型不一致。',
    `签派要求：${expected}`,
    resolvedCode ? `本站识别结果：${resolvedCode}` : '',
    `MSFS TITLE：${identity.title || '(空)'}`,
    `MSFS ATC TYPE：${identity.atcType || '(空)'}`,
    `MSFS ATC MODEL：${identity.atcModel || '(空)'}`,
    aliases ? `已配置别名：${aliases}` : '',
    patterns ? `已配置 TITLE 关键字：${patterns}` : '',
    '请在“机队信息 → 机型维护”中为该机型补充 MSFS ATC MODEL、别名或 TITLE 关键字，或确认模拟器当前加载的飞机正确。'
  ].filter(Boolean).join('\n');
}
