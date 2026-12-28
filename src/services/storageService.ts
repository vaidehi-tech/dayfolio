import type {
  Achievement,
  DataOrigin,
  DataUpdater,
  InnerQuestStorageEnvelope,
  JournalEntry,
  LegacyDayfolioData,
  LegacyDayfolioRecords,
  LegacyGoalRecord,
  LegacyMoodRecord,
  MigrationMetadata,
  RecordOrigin,
  SMARTGoal,
  Tracker,
  UserPreferences,
} from '../types/index'

export const INNERQUEST_STORAGE_KEY = 'innerquest-data'
export const DAYFOLIO_STORAGE_KEY = 'dayfolio-data'
export const INNERQUEST_SCHEMA_VERSION = 1

const DEFAULT_ACCENT = '#829B83'
const DEFAULT_MOOD_COLORS: Record<string, string> = {
  Amazing: '#829B83',
  Happy: '#F0DFA5',
  Neutral: '#B9A5CC',
  Sad: '#AAB7C8',
  Stressed: '#E8B9A7',
}

function nowIso(): string {
  return new Date().toISOString()
}

function createId(prefix: string): string {
  const randomUUID = globalThis.crypto?.randomUUID
  if (typeof randomUUID === 'function') return `${prefix}-${randomUUID.call(globalThis.crypto)}`
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

function asNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function asBooleanRecord(value: unknown): Record<string, boolean> {
  const record = asRecord(value)
  if (!record) return {}
  return Object.fromEntries(
    Object.entries(record).filter((entry): entry is [string, boolean] => typeof entry[1] === 'boolean'),
  )
}

function asStringRecord(value: unknown): Record<string, string> {
  const record = asRecord(value)
  if (!record) return {}
  return Object.fromEntries(
    Object.entries(record).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
  )
}

function isLocalDate(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
}

function uniqueById<T extends { id: string }>(records: T[]): T[] {
  const ids = new Set<string>()
  return records.filter((record) => {
    if (ids.has(record.id)) return false
    ids.add(record.id)
    return true
  })
}

function getLocalStorage(): Storage | null {
  try {
    return typeof globalThis.localStorage === 'undefined' ? null : globalThis.localStorage
  } catch {
    return null
  }
}

function isEnvelope(value: unknown): value is InnerQuestStorageEnvelope {
  const record = asRecord(value)
  const profile = asRecord(record?.profile)
  const migration = asRecord(record?.migration)
  const legacy = asRecord(record?.legacy)
  return record?.schemaVersion === INNERQUEST_SCHEMA_VERSION
    && typeof profile?.id === 'string'
    && typeof profile?.name === 'string'
    && typeof profile?.points === 'number'
    && asRecord(profile.preferences) !== null
    && Array.isArray(record.baselineAssessments)
    && Array.isArray(record.goals)
    && Array.isArray(record.goalMilestones)
    && Array.isArray(record.temperamentAssessments)
    && Array.isArray(record.dailyCheckIns)
    && Array.isArray(record.resolutions)
    && Array.isArray(record.resolutionDailyLogs)
    && Array.isArray(record.growthAssessments)
    && Array.isArray(record.achievements)
    && Array.isArray(record.journalEntries)
    && Array.isArray(record.trackers)
    && asRecord(record.tasks) !== null
    && legacy !== null
    && migration !== null
}

function defaultPreferences(): UserPreferences {
  return {
    theme: 'Ivory',
    accent: DEFAULT_ACCENT,
    moodColors: { ...DEFAULT_MOOD_COLORS },
  }
}

function emptyLegacyRecords(corruptedInnerQuestData: string | null = null): LegacyDayfolioRecords {
  return {
    rawData: null,
    moodRecords: [],
    taskRecords: {},
    achievementEvidence: { points: 0, tasks: {} },
    corruptedInnerQuestData,
  }
}

function makeMigration(
  status: MigrationMetadata['status'],
  sourceKey: string | null,
  timestamp: string | null,
): MigrationMetadata {
  return {
    completed: status !== 'storage-unavailable',
    status,
    sourceKey,
    migratedAt: timestamp,
  }
}

function createEmptyEnvelope(
  options: {
    now?: string
    migration?: MigrationMetadata
    legacy?: LegacyDayfolioRecords
    profile?: InnerQuestStorageEnvelope['profile']
    dataOrigin?: DataOrigin
    recordOrigins?: Record<string, RecordOrigin>
  } = {},
): InnerQuestStorageEnvelope {
  const timestamp = options.now ?? nowIso()
  const profile = options.profile ?? {
    id: createId('profile'),
    name: 'You',
    points: 0,
    preferences: defaultPreferences(),
    createdAt: timestamp,
    updatedAt: timestamp,
  }

  return {
    schemaVersion: INNERQUEST_SCHEMA_VERSION,
    profile: { ...profile, updatedAt: timestamp },
    baselineAssessments: [],
    goals: [],
    goalMilestones: [],
    temperamentAssessments: [],
    dailyCheckIns: [],
    resolutions: [],
    resolutionDailyLogs: [],
    growthAssessments: [],
    achievements: [],
    journalEntries: [],
    trackers: [],
    tasks: {},
    legacy: options.legacy ?? emptyLegacyRecords(),
    migration: options.migration ?? makeMigration('fresh', null, timestamp),
    dataOrigin: options.dataOrigin ?? 'empty',
    recordOrigins: options.recordOrigins ?? {},
  }
}

function parseJson(raw: string | null): { value: unknown; corrupt: boolean } {
  if (raw === null) return { value: null, corrupt: false }
  try {
    return { value: JSON.parse(raw) as unknown, corrupt: false }
  } catch {
    return { value: null, corrupt: true }
  }
}

function writeEnvelope(storage: Storage, envelope: InnerQuestStorageEnvelope): boolean {
  try {
    storage.setItem(INNERQUEST_STORAGE_KEY, JSON.stringify(envelope))
    return true
  } catch {
    return false
  }
}

function importedTimestamp(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback
  const parsed = Date.parse(value)
  return Number.isNaN(parsed) ? fallback : new Date(parsed).toISOString()
}

function migratePreferences(value: unknown): UserPreferences {
  const legacy = asRecord(value) ?? {}
  const theme = legacy.theme
  const validThemes = ['Ivory', 'Sage', 'Lavender', 'Midnight'] as const
  const moodColors = asStringRecord(legacy.moodColors)

  return {
    ...legacy,
    theme: validThemes.includes(theme as typeof validThemes[number])
      ? theme as UserPreferences['theme']
      : 'Ivory',
    accent: asString(legacy.accent, DEFAULT_ACCENT),
    moodColors: { ...DEFAULT_MOOD_COLORS, ...moodColors },
  }
}

function migrateGoal(
  value: unknown,
  index: number,
  profileId: string,
  timestamp: string,
): SMARTGoal | null {
  const legacy = asRecord(value) as LegacyGoalRecord | null
  if (!legacy) return null
  const title = asString(legacy.title).trim()
  if (!title) return null

  const endDate = isLocalDate(legacy.end) ? legacy.end : null
  const target = asNumber(legacy.target, 0)
  const criteria = {
    specific: title,
    measurable: target > 0 ? `Complete ${target} times` : '',
    achievable: '',
    relevant: '',
    timeBound: endDate ?? '',
  }
  const criteriaComplete = Object.values(criteria).every((item) => item.trim().length > 0)
  const sourceId = asString(legacy.id, String(index))

  return {
    id: `dayfolio-goal-${encodeURIComponent(sourceId)}`,
    profileId,
    title,
    description: '',
    category: asString(legacy.category, 'Lifestyle'),
    criteria,
    needsSMARTReview: !criteriaComplete,
    startDate: null,
    endDate,
    status: 'active',
    milestoneIds: [],
    createdAt: timestamp,
    updatedAt: timestamp,
    legacy: { ...legacy },
  }
}

function migrateTracker(
  value: unknown,
  index: number,
  profileId: string,
  timestamp: string,
): Tracker | null {
  const legacy = asRecord(value)
  if (!legacy) return null
  const name = asString(legacy.name).trim()
  if (!name) return null
  const sourceId = asString(legacy.id, String(index))
  const rawEntries = asRecord(legacy.entries) ?? {}
  const entries = Object.fromEntries(
    Object.entries(rawEntries).filter((entry): entry is [string, number] =>
      isLocalDate(entry[0]) && typeof entry[1] === 'number' && Number.isFinite(entry[1])),
  )

  return {
    id: `dayfolio-tracker-${encodeURIComponent(sourceId)}`,
    profileId,
    name,
    category: asString(legacy.category, 'Lifestyle'),
    color: asString(legacy.color, DEFAULT_ACCENT),
    icon: asString(legacy.icon, 'heart'),
    target: Math.max(1, asNumber(legacy.target, 1)),
    entries,
    createdAt: timestamp,
    updatedAt: timestamp,
    legacy: { ...legacy },
  }
}

function migrateJournalEntries(
  value: unknown,
  profileId: string,
  timestamp: string,
): JournalEntry[] {
  const journals = asRecord(value)
  if (!journals) return []

  return Object.entries(journals).flatMap(([date, rawEntry]) => {
    const entry = asRecord(rawEntry)
    if (!isLocalDate(date) || !entry) return []
    return [{
      id: `dayfolio-journal-${encodeURIComponent(date)}`,
      profileId,
      date,
      text: asString(entry.text),
      gratitude: asString(entry.gratitude),
      highlight: asString(entry.highlight),
      createdAt: timestamp,
      updatedAt: timestamp,
    }]
  })
}

function migrateAchievements(value: unknown, profileId: string, timestamp: string): Achievement[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((item, index) => {
    const record = asRecord(item)
    if (!record || (record.earned !== true && typeof record.earnedAt !== 'string')) return []
    const code = asString(record.code, asString(record.id, `legacy-${index}`))
    return [{
      id: `dayfolio-achievement-${encodeURIComponent(code)}`,
      profileId,
      code,
      title: asString(record.title, code),
      description: asString(record.description),
      earnedAt: importedTimestamp(record.earnedAt, timestamp),
      evidence: { source: 'dayfolio', explicitlyEarned: true },
    }]
  })
}

function convertLegacyData(
  raw: LegacyDayfolioData,
  timestamp: string,
  corruptedInnerQuestData: string | null,
): InnerQuestStorageEnvelope {
  const rawPreferences = asRecord(raw.preferences) ?? {}
  const profileId = 'dayfolio-profile'
  const points = Math.max(0, asNumber(raw.points, 0))
  const profile = {
    id: profileId,
    name: asString(rawPreferences.name, 'You'),
    points,
    preferences: migratePreferences(raw.preferences),
    createdAt: importedTimestamp(rawPreferences.createdAt, timestamp),
    updatedAt: timestamp,
  }
  const legacyMoods = asRecord(raw.moods) ?? {}
  const moodRecords: LegacyMoodRecord[] = Object.entries(legacyMoods).flatMap(([date, value]) => {
    const mood = asRecord(value)
    if (!isLocalDate(date) || !mood || typeof mood.mood !== 'string') return []
    return [{ date, mood: mood.mood, note: asString(mood.note) }]
  })
  const taskRecords = asBooleanRecord(raw.tasks)
  const legacy = {
    rawData: raw,
    moodRecords,
    taskRecords,
    achievementEvidence: { points, tasks: { ...taskRecords } },
    corruptedInnerQuestData,
  }
  const goals = uniqueById(
    (Array.isArray(raw.goals) ? raw.goals : [])
      .map((goal, index) => migrateGoal(goal, index, profileId, timestamp))
      .filter((goal): goal is SMARTGoal => goal !== null),
  )
  const trackers = uniqueById(
    (Array.isArray(raw.trackers) ? raw.trackers : [])
      .map((tracker, index) => migrateTracker(tracker, index, profileId, timestamp))
      .filter((tracker): tracker is Tracker => tracker !== null),
  )
  const journalEntries = uniqueById(migrateJournalEntries(raw.journals, profileId, timestamp))
  const achievements = uniqueById(migrateAchievements(raw.achievements, profileId, timestamp))

  const envelope: InnerQuestStorageEnvelope = {
    ...createEmptyEnvelope({ now: timestamp, profile, legacy }),
    goals,
    trackers,
    journalEntries,
    achievements,
    tasks: { ...taskRecords },
    migration: makeMigration('migrated', DAYFOLIO_STORAGE_KEY, timestamp),
    dataOrigin: 'migrated',
  }
  return { ...envelope, recordOrigins: collectRecordOrigins(envelope, 'migrated') }
}

function makeDemoEnvelope(
  timestamp: string,
  migration: MigrationMetadata,
  legacy: LegacyDayfolioRecords,
): InnerQuestStorageEnvelope {
  const today = new Date(timestamp)
  const date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
  const profileId = 'demo-profile'
  const demoRaw: LegacyDayfolioData = {
    points: 245,
    preferences: { name: 'Parth', theme: 'Ivory', accent: DEFAULT_ACCENT, moodColors: DEFAULT_MOOD_COLORS },
    trackers: [
      { id: 'water', name: 'Water', category: 'Health', color: '#77A6B6', icon: 'droplet', target: 8, entries: {} },
      { id: 'sleep', name: 'Sleep', category: 'Health', color: '#B9A5CC', icon: 'moon', target: 8, entries: { [date]: 7 } },
      { id: 'move', name: 'Movement', category: 'Health', color: DEFAULT_ACCENT, icon: 'footprints', target: 30, entries: { [date]: 25 } },
      { id: 'study', name: 'Study', category: 'Learning', color: '#E8B9A7', icon: 'book', target: 2, entries: {} },
    ],
    goals: [
      { id: 'goal-1', title: 'Move every day', category: 'Health', target: 30, end: '2026-01-28', points: 100, completed: {} },
      { id: 'goal-2', title: 'Read 5 books', category: 'Learning', target: 5, end: '2026-03-28', points: 150, completed: {} },
    ],
    journals: {
      [date]: {
        text: 'Today felt calm and productive. I made space for the things that matter.',
        gratitude: 'A slow morning, good coffee, and a clear plan.',
        highlight: 'Completed a focused study session.',
      },
    },
    tasks: { [`${date}-water`]: true, [`${date}-move`]: true },
    moods: Object.fromEntries(Array.from({ length: 30 }, (_, index) => {
      const moodDate = new Date(today)
      moodDate.setDate(today.getDate() - index)
      const moodKey = `${moodDate.getFullYear()}-${String(moodDate.getMonth() + 1).padStart(2, '0')}-${String(moodDate.getDate()).padStart(2, '0')}`
      const moodNames = ['Amazing', 'Happy', 'Happy', 'Neutral', 'Amazing', 'Sad', 'Happy', 'Stressed']
      return [moodKey, { mood: moodNames[index % moodNames.length], note: '' }]
    })),
  }
  const envelope = convertLegacyData(demoRaw, timestamp, null)
  const demoEnvelope: InnerQuestStorageEnvelope = {
    ...envelope,
    profile: { ...envelope.profile, id: profileId },
    goals: envelope.goals.map((goal) => ({ ...goal, profileId })),
    trackers: envelope.trackers.map((tracker) => ({ ...tracker, profileId })),
    journalEntries: envelope.journalEntries.map((entry) => ({ ...entry, profileId })),
    tasks: { ...demoRaw.tasks },
    legacy: {
      ...envelope.legacy,
      rawData: legacy.rawData ?? envelope.legacy.rawData,
      achievementEvidence: legacy.achievementEvidence,
      corruptedInnerQuestData: legacy.corruptedInnerQuestData,
    },
    migration,
    dataOrigin: 'demo',
  }
  return { ...demoEnvelope, recordOrigins: collectRecordOrigins(demoEnvelope, 'demo') }
}

export function migrateData(): InnerQuestStorageEnvelope {
  const storage = getLocalStorage()
  if (!storage) {
    const timestamp = nowIso()
    return createEmptyEnvelope({
      now: timestamp,
      migration: makeMigration('storage-unavailable', null, null),
    })
  }

  let innerQuestRaw: string | null
  let dayfolioRaw: string | null
  try {
    innerQuestRaw = storage.getItem(INNERQUEST_STORAGE_KEY)
    dayfolioRaw = storage.getItem(DAYFOLIO_STORAGE_KEY)
  } catch {
    const timestamp = nowIso()
    return createEmptyEnvelope({
      now: timestamp,
      migration: makeMigration('storage-unavailable', null, null),
    })
  }

  const current = parseJson(innerQuestRaw)
  if (isEnvelope(current.value)) return current.value
  const currentRecord = asRecord(current.value)
  if (typeof currentRecord?.schemaVersion === 'number'
    && currentRecord.schemaVersion > INNERQUEST_SCHEMA_VERSION) {
    return createEmptyEnvelope({
      now: nowIso(),
      migration: {
        completed: false,
        status: 'unsupported-version',
        sourceKey: INNERQUEST_STORAGE_KEY,
        migratedAt: null,
      },
    })
  }

  const legacyResult = parseJson(dayfolioRaw)
  const timestamp = nowIso()
  const corruptedInnerQuestData = current.corrupt ? innerQuestRaw : null
  let envelope: InnerQuestStorageEnvelope

  if (asRecord(legacyResult.value)) {
    envelope = convertLegacyData(
      legacyResult.value as LegacyDayfolioData,
      timestamp,
      corruptedInnerQuestData,
    )
  } else {
    const status = legacyResult.corrupt ? 'legacy-corrupt' : 'fresh'
    envelope = createEmptyEnvelope({
      now: timestamp,
      migration: makeMigration(status, legacyResult.corrupt ? DAYFOLIO_STORAGE_KEY : null, timestamp),
      legacy: {
        ...emptyLegacyRecords(corruptedInnerQuestData),
      },
    })
  }

  if (!writeEnvelope(storage, envelope)) {
    return {
      ...envelope,
      migration: makeMigration('storage-unavailable', envelope.migration.sourceKey, null),
    }
  }
  return envelope
}

export function getData(): InnerQuestStorageEnvelope {
  return migrateData()
}

export function saveData(data: InnerQuestStorageEnvelope): boolean {
  if (!isEnvelope(data)) return false
  const storage = getLocalStorage()
  if (!storage) return false

  try {
    const existingRaw = storage.getItem(INNERQUEST_STORAGE_KEY)
    const existing = parseJson(existingRaw)
    const currentVersion = asRecord(existing.value)?.schemaVersion
    if (typeof currentVersion === 'number' && currentVersion > INNERQUEST_SCHEMA_VERSION) return false
    storage.setItem(INNERQUEST_STORAGE_KEY, JSON.stringify(data))
    return true
  } catch {
    return false
  }
}

export function updateData(updater: DataUpdater): InnerQuestStorageEnvelope {
  const current = getData()
  const updated = updater(current)
  if (!saveData(updated)) return current
  return updated
}

export function resetData(): InnerQuestStorageEnvelope {
  return resetDataWithStatus().data
}

export function resetDataWithStatus(): { data: InnerQuestStorageEnvelope; saved: boolean } {
  const current = getData()
  const timestamp = nowIso()
  const reset = createEmptyEnvelope({
    now: timestamp,
    migration: current.migration,
    legacy: current.legacy,
    dataOrigin: 'user',
    recordOrigins: {},
    profile: {
      ...current.profile,
      points: 0,
      updatedAt: timestamp,
    },
  })
  const saved = saveData(reset)
  return { data: saved ? reset : current, saved }
}

export function restoreDemoData(): InnerQuestStorageEnvelope {
  return restoreDemoDataWithStatus().data
}

export function restoreDemoDataWithStatus(): { data: InnerQuestStorageEnvelope; saved: boolean } {
  const current = getData()
  const timestamp = nowIso()
  const demo = makeDemoEnvelope(timestamp, current.migration, current.legacy)
  const saved = saveData(demo)
  return { data: saved ? demo : current, saved }
}

function collectRecordOrigins(
  envelope: InnerQuestStorageEnvelope,
  origin: RecordOrigin,
): Record<string, RecordOrigin> {
  const recordOrigins: Record<string, RecordOrigin> = {}
  const mark = (kind: string, id: string) => { recordOrigins[`${kind}:${id}`] = origin }
  mark('profile', envelope.profile.id)
  envelope.baselineAssessments.forEach((record) => mark('baseline', record.id))
  envelope.goals.forEach((record) => mark('goal', record.id))
  envelope.goalMilestones.forEach((record) => mark('milestone', record.id))
  envelope.temperamentAssessments.forEach((record) => mark('temperament', record.id))
  envelope.dailyCheckIns.forEach((record) => mark('check-in', record.id))
  envelope.resolutions.forEach((record) => mark('resolution', record.id))
  envelope.resolutionDailyLogs.forEach((record) => mark('resolution-log', record.id))
  envelope.growthAssessments.forEach((record) => mark('growth', record.id))
  envelope.achievements.forEach((record) => mark('achievement', record.id))
  envelope.journalEntries.forEach((record) => mark('journal', record.date))
  envelope.trackers.forEach((record) => mark('tracker', record.id))
  envelope.legacy.moodRecords.forEach((record) => mark('mood', record.date))
  Object.keys(envelope.tasks).forEach((key) => mark('task', key))
  return recordOrigins
}