import type {
  DataOrigin,
  InnerQuestStorageEnvelope,
  JournalEntry as StoredJournalEntry,
  LegacyGoalRecord,
  LegacyMoodRecord,
  RecordOrigin,
  SMARTCriteria,
  SMARTGoal,
  ThemeName,
  Tracker as StoredTracker,
  UserPreferences,
} from '../types/index'
import {
  getData,
  resetDataWithStatus,
  restoreDemoDataWithStatus,
  updateData,
} from './storageService.ts'

export interface AppTracker {
  id: string
  name: string
  category: string
  color: string
  icon: string
  target: number
  entries: Record<string, number>
}

export interface AppGoal {
  id: string
  title: string
  category: string
  target: number
  end: string
  completed: Record<string, boolean>
  points: number
}

export interface AppMoodEntry {
  mood: string
  note: string
}

export interface AppJournalEntry {
  text: string
  gratitude: string
  highlight: string
}

export interface AppPreferences {
  name: string
  theme: ThemeName
  accent: string
  moodColors: Record<string, string>
}

export interface AppData {
  trackers: AppTracker[]
  goals: AppGoal[]
  moods: Record<string, AppMoodEntry>
  journals: Record<string, AppJournalEntry>
  points: number
  tasks: Record<string, boolean>
  preferences: AppPreferences
  dataOrigin: DataOrigin
  recordOrigins: Record<string, RecordOrigin>
}

const DEFAULT_MOOD_COLORS: Record<string, string> = {
  Amazing: '#829B83',
  Happy: '#F0DFA5',
  Neutral: '#B9A5CC',
  Sad: '#AAB7C8',
  Stressed: '#E8B9A7',
}

const DEFAULT_PREFERENCES: AppPreferences = {
  name: 'You',
  theme: 'Ivory',
  accent: '#9282A5',
  moodColors: DEFAULT_MOOD_COLORS,
}

const EMPTY_SMART_CRITERIA: SMARTCriteria = {
  specific: '',
  measurable: '',
  achievable: '',
  relevant: '',
  timeBound: '',
}

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {}
}

function asString(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback
}

function asNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function booleanRecord(value: unknown): Record<string, boolean> {
  return Object.fromEntries(
    Object.entries(asRecord(value)).filter((entry): entry is [string, boolean] => typeof entry[1] === 'boolean'),
  )
}

function inferDataOrigin(envelope: InnerQuestStorageEnvelope): DataOrigin {
  if (envelope.dataOrigin) return envelope.dataOrigin
  if (envelope.profile.id === 'demo-profile') return 'demo'
  if (envelope.migration.status === 'migrated' || envelope.legacy.rawData !== null) return 'migrated'
  if (envelope.migration.status === 'fresh') return 'empty'
  return 'user'
}

function originFor(
  envelope: InnerQuestStorageEnvelope,
  recordKey: string,
  dataOrigin: DataOrigin,
): RecordOrigin {
  return envelope.recordOrigins?.[recordKey]
    ?? (dataOrigin === 'demo' || dataOrigin === 'migrated' ? dataOrigin : 'user')
}

function getLegacyId(legacy: Record<string, unknown> | undefined, fallback: string): string {
  return asString(legacy?.id, fallback)
}

function recordKey(kind: string, id: string): string {
  return `${kind}:${id}`
}

function isSame(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right)
}

function appContent(data: AppData) {
  return {
    trackers: data.trackers,
    goals: data.goals,
    moods: data.moods,
    journals: data.journals,
    points: data.points,
    tasks: data.tasks,
    preferences: data.preferences,
  }
}

function goalToApp(goal: SMARTGoal): AppGoal {
  const legacy = goal.legacy as LegacyGoalRecord | undefined
  return {
    id: asString(legacy?.id, goal.id),
    title: goal.title,
    category: goal.category,
    target: asNumber(legacy?.target, 0),
    end: asString(legacy?.end, goal.endDate ?? ''),
    completed: booleanRecord(legacy?.completed),
    points: asNumber(legacy?.points, 0),
  }
}

function trackerToApp(tracker: StoredTracker): AppTracker {
  const legacy = asRecord(tracker.legacy)
  return {
    id: getLegacyId(legacy, tracker.id),
    name: tracker.name,
    category: tracker.category,
    color: tracker.color,
    icon: tracker.icon,
    target: tracker.target,
    entries: { ...tracker.entries },
  }
}

export function hydrateAppData(envelope: InnerQuestStorageEnvelope): AppData {
  const dataOrigin = inferDataOrigin(envelope)
  const preferences = envelope.profile.preferences as UserPreferences
  const originMap = envelope.recordOrigins ?? {}

  return {
    trackers: envelope.trackers.map(trackerToApp),
    goals: envelope.goals
      .filter((goal) => goal.status !== 'archived')
      .map(goalToApp),
    moods: Object.fromEntries(envelope.legacy.moodRecords.map((record) => [
      record.date,
      { mood: record.mood, note: record.note },
    ])),
    journals: Object.fromEntries(envelope.journalEntries.map((entry) => [
      entry.date,
      { text: entry.text, gratitude: entry.gratitude, highlight: entry.highlight },
    ])),
    points: envelope.profile.points,
    tasks: { ...envelope.tasks },
    preferences: {
      ...DEFAULT_PREFERENCES,
      ...preferences,
      name: envelope.profile.name,
      theme: preferences.theme,
      accent: preferences.accent,
      moodColors: { ...DEFAULT_MOOD_COLORS, ...preferences.moodColors },
    },
    dataOrigin,
    recordOrigins: { ...originMap },
  }
}

function normalizeLegacyGoal(
  appGoal: AppGoal,
  existing: SMARTGoal | undefined,
  profileId: string,
  timestamp: string,
): SMARTGoal {
  const legacy: LegacyGoalRecord = {
    ...existing?.legacy,
    id: appGoal.id,
    title: appGoal.title,
    category: appGoal.category,
    target: appGoal.target,
    end: appGoal.end,
    completed: { ...appGoal.completed },
    points: appGoal.points,
  }
  const endDate = /^\d{4}-\d{2}-\d{2}$/.test(appGoal.end) ? appGoal.end : null

  return {
    id: existing?.id ?? `ui-goal-${encodeURIComponent(appGoal.id)}`,
    profileId,
    title: appGoal.title,
    description: existing?.description ?? '',
    category: appGoal.category,
    criteria: existing?.criteria ?? { ...EMPTY_SMART_CRITERIA },
    needsSMARTReview: existing?.needsSMARTReview ?? true,
    startDate: existing?.startDate ?? null,
    endDate,
    status: existing?.status ?? 'active',
    milestoneIds: existing?.milestoneIds ?? [],
    createdAt: existing?.createdAt ?? timestamp,
    updatedAt: existing && isSame(goalToApp(existing), appGoal) ? existing.updatedAt : timestamp,
    legacy,
  }
}

function normalizeTracker(
  appTracker: AppTracker,
  existing: StoredTracker | undefined,
  profileId: string,
  timestamp: string,
): StoredTracker {
  const legacy = asRecord(existing?.legacy)
  const same = existing !== undefined && isSame(trackerToApp(existing), appTracker)
  return {
    id: existing?.id ?? `ui-tracker-${encodeURIComponent(appTracker.id)}`,
    profileId,
    name: appTracker.name,
    category: appTracker.category,
    color: appTracker.color,
    icon: appTracker.icon,
    target: appTracker.target,
    entries: { ...appTracker.entries },
    createdAt: existing?.createdAt ?? timestamp,
    updatedAt: same ? existing.updatedAt : timestamp,
    legacy: {
      ...legacy,
      id: appTracker.id,
      name: appTracker.name,
      category: appTracker.category,
      color: appTracker.color,
      icon: appTracker.icon,
      target: appTracker.target,
      entries: { ...appTracker.entries },
    },
  }
}

function normalizeJournal(
  date: string,
  appEntry: AppJournalEntry,
  existing: StoredJournalEntry | undefined,
  profileId: string,
  timestamp: string,
): StoredJournalEntry {
  const same = existing !== undefined && isSame({
    text: existing.text,
    gratitude: existing.gratitude,
    highlight: existing.highlight,
  }, appEntry)
  return {
    ...existing,
    id: existing?.id ?? `ui-journal-${encodeURIComponent(date)}`,
    profileId,
    date,
    text: appEntry.text,
    gratitude: appEntry.gratitude,
    highlight: appEntry.highlight,
    createdAt: existing?.createdAt ?? timestamp,
    updatedAt: same ? existing.updatedAt : timestamp,
  }
}

export function syncAppDataToEnvelope(
  current: InnerQuestStorageEnvelope,
  appData: AppData,
  timestamp = new Date().toISOString(),
): InnerQuestStorageEnvelope {
  const currentAppData = hydrateAppData(current)
  if (isSame(appContent(currentAppData), appContent(appData))) return current

  const recordOrigins: Record<string, RecordOrigin> = { ...(current.recordOrigins ?? {}) }
  const profileChanged = !isSame({
    name: current.profile.name,
    points: current.profile.points,
    preferences: current.profile.preferences,
  }, {
    name: appData.preferences.name,
    points: appData.points,
    preferences: { ...current.profile.preferences, ...appData.preferences },
  })
  if (profileChanged) recordOrigins[recordKey('profile', current.profile.id)] = 'user'

  const currentGoalsByAppId = new Map(current.goals.map((goal) => [
    getLegacyId(goal.legacy, goal.id),
    goal,
  ]))
  const visibleGoals = appData.goals.map((goal) => {
    const existing = currentGoalsByAppId.get(goal.id)
    const normalized = normalizeLegacyGoal(goal, existing, current.profile.id, timestamp)
    const origin = existing && isSame(goalToApp(existing), goal)
      ? originFor(current, recordKey('goal', existing.id), currentAppData.dataOrigin)
      : 'user'
    recordOrigins[recordKey('goal', normalized.id)] = origin
    return normalized
  })
  const visibleGoalIds = new Set(visibleGoals.map((goal) => goal.id))
  const archivedGoals = current.goals
    .filter((goal) => goal.status === 'archived')
    .map((goal) => ({ ...goal }))
  const removedGoals = current.goals
    .filter((goal) => goal.status !== 'archived' && !visibleGoalIds.has(goal.id))
    .map((goal) => ({ ...goal, status: 'archived' as const, updatedAt: timestamp }))
  for (const goal of [...archivedGoals, ...removedGoals]) {
    recordOrigins[recordKey('goal', goal.id)] = originFor(current, recordKey('goal', goal.id), currentAppData.dataOrigin)
  }

  const currentTrackersByAppId = new Map(current.trackers.map((tracker) => [
    getLegacyId(tracker.legacy, tracker.id),
    tracker,
  ]))
  const trackers = appData.trackers.map((tracker) => {
    const existing = currentTrackersByAppId.get(tracker.id)
    const normalized = normalizeTracker(tracker, existing, current.profile.id, timestamp)
    recordOrigins[recordKey('tracker', normalized.id)] = existing && isSame(trackerToApp(existing), tracker)
      ? originFor(current, recordKey('tracker', existing.id), currentAppData.dataOrigin)
      : 'user'
    return normalized
  })
  const nextTrackerIds = new Set(trackers.map((tracker) => tracker.id))
  for (const [appId, existing] of currentTrackersByAppId) {
    if (!appData.trackers.some((tracker) => tracker.id === appId)) {
      delete recordOrigins[recordKey('tracker', existing.id)]
    }
  }
  for (const tracker of current.trackers) {
    if (!nextTrackerIds.has(tracker.id)) delete recordOrigins[recordKey('tracker', tracker.id)]
  }

  const currentJournalsByDate = new Map(current.journalEntries.map((entry) => [entry.date, entry]))
  const journalEntries = Object.entries(appData.journals).map(([date, entry]) => {
    const existing = currentJournalsByDate.get(date)
    const normalized = normalizeJournal(date, entry, existing, current.profile.id, timestamp)
    const same = existing !== undefined && isSame({
      text: existing.text,
      gratitude: existing.gratitude,
      highlight: existing.highlight,
    }, entry)
    recordOrigins[recordKey('journal', date)] = same
      ? originFor(current, recordKey('journal', date), currentAppData.dataOrigin)
      : 'user'
    return normalized
  })
  const journalDates = new Set(journalEntries.map((entry) => entry.date))
  for (const entry of current.journalEntries) {
    if (!journalDates.has(entry.date)) delete recordOrigins[recordKey('journal', entry.date)]
  }

  const existingMoods = new Map(current.legacy.moodRecords.map((record) => [record.date, record]))
  const moodRecords: LegacyMoodRecord[] = Object.entries(appData.moods).map(([date, entry]) => {
    const existing = existingMoods.get(date)
    const same = existing?.mood === entry.mood && existing.note === entry.note
    recordOrigins[recordKey('mood', date)] = same
      ? originFor(current, recordKey('mood', date), currentAppData.dataOrigin)
      : 'user'
    return { ...existing, date, mood: entry.mood, note: entry.note }
  })
  const moodDates = new Set(moodRecords.map((record) => record.date))
  for (const record of current.legacy.moodRecords) {
    if (!moodDates.has(record.date)) delete recordOrigins[recordKey('mood', record.date)]
  }

  const tasks = { ...appData.tasks }
  for (const [key, value] of Object.entries(tasks)) {
    const same = current.tasks[key] === value
    recordOrigins[recordKey('task', key)] = same
      ? originFor(current, recordKey('task', key), currentAppData.dataOrigin)
      : 'user'
  }
  for (const key of Object.keys(current.tasks)) {
    if (!Object.hasOwn(tasks, key)) delete recordOrigins[recordKey('task', key)]
  }

  const preferences: UserPreferences = {
    ...current.profile.preferences,
    ...appData.preferences,
    moodColors: { ...appData.preferences.moodColors },
  }

  return {
    ...current,
    profile: {
      ...current.profile,
      name: appData.preferences.name,
      points: appData.points,
      preferences,
      updatedAt: profileChanged ? timestamp : current.profile.updatedAt,
    },
    goals: [...visibleGoals, ...archivedGoals, ...removedGoals],
    trackers,
    journalEntries,
    tasks,
    legacy: { ...current.legacy, moodRecords },
    dataOrigin: 'user',
    recordOrigins,
  }
}

export function initializeAppData(): AppData {
  let envelope = getData()
  const hasSavedRecords = envelope.profile.points > 0
    || envelope.trackers.length > 0
    || envelope.goals.length > 0
    || envelope.journalEntries.length > 0
    || envelope.dailyCheckIns.length > 0
    || envelope.resolutions.length > 0
    || envelope.achievements.length > 0
    || Object.values(envelope.tasks).some(Boolean)
    || envelope.legacy.moodRecords.length > 0

  if (envelope.migration.status === 'fresh'
    && envelope.dataOrigin === 'empty'
    && !hasSavedRecords
    && envelope.legacy.rawData === null) {
    envelope = restoreDemoDataWithStatus().data
  }
  return hydrateAppData(envelope)
}

export function persistAppData(appData: AppData): {
  envelope: InnerQuestStorageEnvelope
  saved: boolean
} {
  let proposed: InnerQuestStorageEnvelope | null = null
  const envelope = updateData((current) => {
    proposed = syncAppDataToEnvelope(current, appData)
    return proposed
  })
  return { envelope, saved: proposed === envelope }
}

export function restoreDemoAppData(): { data: AppData; saved: boolean } {
  const result = restoreDemoDataWithStatus()
  return { data: hydrateAppData(result.data), saved: result.saved }
}

export function resetAppData(): { data: AppData; saved: boolean } {
  const result = resetDataWithStatus()
  return { data: hydrateAppData(result.data), saved: result.saved }
}
