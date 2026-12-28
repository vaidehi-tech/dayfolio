import { useEffect, useRef, useState } from 'react'

import type { Session } from '@supabase/supabase-js'
import type { SMARTCriteria } from './types/index'
import { motion, AnimatePresence } from 'framer-motion'
import {
  LayoutDashboard, Grid3X3, SlidersHorizontal, Target, BookOpen, Trophy,
  TrendingUp, Settings as SettingsIcon, Plus, Check, ChevronLeft, ChevronRight, X,
  Flame, Sparkles, Sun, Droplets, Moon, Footprints, Heart, Search,
  CalendarDays, MoreHorizontal, Trash2, RotateCcw, Lock, LogOut, Utensils, Archive
} from 'lucide-react'
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis, PieChart, Pie, Cell } from 'recharts'
import './dayfolio.css'
import './wellness.css'
import './stabilization.css'
import AuthScreen from './AuthScreen'
import { supabase } from './services/supabase'
import { addLocalDays, daysInMonth, formatLocalDate, getCurrentClockSnapshot, isFutureDateInCurrentMonth, localDate, recentLocalDates } from './utils/dateHelpers'
import { buildGoalCoachSuggestions, buildWeeklyTaskActivity, calculateGoalProgress, calculateSMARTScore, calculateStreak, toggleTaskCompletion } from './utils/calculations'
import {
  FoodSection,
  PeriodTrackerSection,
  WellnessSection,
  WellnessSnapshot,
  WorkoutSection,
} from './WellnessSections'
import {
  foodCategories,
  mealTypes,
  workoutCategories,
  type FoodEntry,
  type Gender,
  type PeriodEntry,
  type WorkoutEntry,
} from './types/wellness'
import {
  archiveUserRecoverySources,
  archiveLegacyState,
  claimLegacyState,
  clearLegacyAppStateSources,
  getLegacyStateOwner,
  readLegacyAppStateSources,
  readLegacyStateArchives,
  readUserRecoverySources,
  saveUserAppState,
  type LegacyStateSources,
} from './services/clientDatabase'

type View = 'Overview' | 'Wellness' | 'Workout' | 'Food' | 'Period Tracker' | 'Year in Pixels' | 'My Trackers' | 'Goals & Challenges' | 'Daily Journal' | 'My Achievements' | 'Growth Insights' | 'Settings'
type Tracker = { id: string; name: string; category: string; color: string; icon: string; target: number; entries: Record<string, number> }
type GoalStatus = 'active' | 'completed' | 'archived'
type Goal = {
  id: string
  title: string
  category: string
  target: number
  end: string
  completed: Record<string, boolean>
  points: number
  description?: string
  criteria?: SMARTCriteria
  needsSMARTReview?: boolean
  status?: GoalStatus
  [key: string]: unknown
}
type MoodEntry = { mood: string; note: string }
type JournalEntry = { id: string; text: string; gratitude: string; highlight: string; createdAt: string; updatedAt: string }
type Preferences = {
  name: string
  theme: 'Ivory' | 'Lavender' | 'Midnight'
  accent: string
  moodColors: Record<string, string>
  gender: Gender
  cycleTrackingEnabled: boolean
}
type AchievementUnlock = { earnedAt: string }
type AppData = {
  trackers: Tracker[]
  goals: Goal[]
  moods: Record<string, MoodEntry>
  journals: Record<string, JournalEntry>
  points: number
  tasks: Record<string, boolean>
  achievements: Record<string, AchievementUnlock>
  preferences: Preferences
  workouts: Record<string, WorkoutEntry>
  foodEntries: FoodEntry[]
  periodEntries: PeriodEntry[]
}
type PendingSourceChoice = {
  sources: LegacyStateSources
  labels: { indexedDb: string; localStorage: string }
  purpose: 'migration' | 'recovery' | 'cloud-conflict'
  legacySourcesToClear?: LegacyStateSources
  cloudStateAfterChoice?: 'recovered' | 'recovery-ready'
  additionalState?: AppData
  followupSources?: LegacyStateSources
  followupLabels?: { indexedDb: string; localStorage: string }
  cloudChoiceStage?: boolean
  cloudUpdatedAt?: string | null
}

const userSaveQueues = new Map<string, Promise<void>>()

function enqueueUserSave<T>(userId: string, operation: () => Promise<T>): Promise<T> {
  const previous = userSaveQueues.get(userId) ?? Promise.resolve()
  const current = previous.catch(() => undefined).then(operation)
  const queueTail = current.then(
    () => undefined,
    () => undefined,
  )
  userSaveQueues.set(userId, queueTail)
  void queueTail.then(
    () => { if (userSaveQueues.get(userId) === queueTail) userSaveQueues.delete(userId) },
  )
  return current
}

async function waitForUserSaves(userId: string): Promise<void> {
  await userSaveQueues.get(userId)?.catch(() => undefined)
}

async function writeCloudState(userId: string, appData: AppData): Promise<void> {
  const client = supabase
  if (!client) throw new Error('Supabase is not configured. Your changes remain in the local recovery copy.')
  const { error } = await client
    .from('dayfolio_state')
    .upsert(
      { user_id: userId, app_data: appData, updated_at: new Date().toISOString() },
      { onConflict: 'user_id' },
    )
  if (error) throw new Error(error.message)
}

async function createCloudStateIfAbsent(
  userId: string,
  appData: AppData,
): Promise<{ state: AppData; inserted: boolean; updatedAt: string | null }> {
  const client = supabase
  if (!client) throw new Error('Supabase is not configured.')
  const { data: insertedRow, error: insertError } = await client
    .from('dayfolio_state')
    .upsert(
      { user_id: userId, app_data: appData, updated_at: new Date().toISOString() },
      { onConflict: 'user_id', ignoreDuplicates: true },
    )
    .select('user_id')
    .maybeSingle()
  if (insertError) throw new Error(insertError.message)

  const { data: row, error: loadError } = await client
    .from('dayfolio_state')
    .select('app_data,updated_at')
    .eq('user_id', userId)
    .maybeSingle()
  if (loadError) throw new Error(loadError.message)
  if (!row) throw new Error('Supabase did not confirm the saved Dayfolio row.')
  return {
    state: normalizeAppData(row.app_data),
    inserted: insertedRow !== null,
    updatedAt: typeof row.updated_at === 'string' ? row.updated_at : null,
  }
}

async function replaceCloudStateIfUnchanged(
  userId: string,
  expectedState: AppData,
  expectedUpdatedAt: string | null,
  replacement: AppData,
): Promise<{ replaced: boolean; state: AppData; updatedAt: string | null }> {
  const client = supabase
  if (!client) throw new Error('Supabase is not configured.')
  const { data: current, error: loadError } = await client
    .from('dayfolio_state')
    .select('app_data,updated_at')
    .eq('user_id', userId)
    .maybeSingle()
  if (loadError) throw new Error(loadError.message)

  if (!current) {
    const inserted = await createCloudStateIfAbsent(userId, replacement)
    return { replaced: inserted.inserted, state: inserted.state, updatedAt: inserted.updatedAt }
  }

  const currentUpdatedAt = typeof current.updated_at === 'string' ? current.updated_at : null
  if (
    !expectedUpdatedAt
    || currentUpdatedAt !== expectedUpdatedAt
    || JSON.stringify(normalizeAppData(current.app_data)) !== JSON.stringify(expectedState)
  ) {
    return { replaced: false, state: normalizeAppData(current.app_data), updatedAt: currentUpdatedAt }
  }

  const nextUpdatedAt = new Date(Math.max(Date.now(), Date.parse(expectedUpdatedAt) + 1)).toISOString()
  const { data: updated, error: updateError } = await client
    .from('dayfolio_state')
    .update({ app_data: replacement, updated_at: nextUpdatedAt })
    .eq('user_id', userId)
    .eq('updated_at', expectedUpdatedAt)
    .select('app_data,updated_at')
    .maybeSingle()
  if (updateError) throw new Error(updateError.message)
  if (updated) {
    return {
      replaced: true,
      state: normalizeAppData(updated.app_data),
      updatedAt: typeof updated.updated_at === 'string' ? updated.updated_at : nextUpdatedAt,
    }
  }

  const { data: latest, error: latestError } = await client
    .from('dayfolio_state')
    .select('app_data,updated_at')
    .eq('user_id', userId)
    .maybeSingle()
  if (latestError) throw new Error(latestError.message)
  if (!latest) {
    const inserted = await createCloudStateIfAbsent(userId, replacement)
    return { replaced: inserted.inserted, state: inserted.state, updatedAt: inserted.updatedAt }
  }
  const latestUpdatedAt = typeof latest.updated_at === 'string' ? latest.updated_at : null
  const latestState = normalizeAppData(latest.app_data)
  if (
    latestUpdatedAt === expectedUpdatedAt
    && JSON.stringify(latestState) === JSON.stringify(expectedState)
  ) {
    throw new Error('Supabase did not confirm the conditional update. Cloud data was left unchanged.')
  }
  return {
    replaced: false,
    state: latestState,
    updatedAt: latestUpdatedAt,
  }
}

const nav = [
  [LayoutDashboard, 'Overview'], [Heart, 'Wellness'], [Footprints, 'Workout'], [Utensils, 'Food'],
  [CalendarDays, 'Period Tracker'], [Grid3X3, 'Year in Pixels'], [SlidersHorizontal, 'My Trackers'],
  [Target, 'Goals & Challenges'], [BookOpen, 'Daily Journal'], [Trophy, 'My Achievements'],
  [TrendingUp, 'Growth Insights'], [SettingsIcon, 'Settings']
] as const

const moodColors: Record<string, string> = { Amazing: '#829B83', Happy: '#F0DFA5', Neutral: '#B9A5CC', Sad: '#AAB7C8', Stressed: '#E8B9A7' }
const INITIAL_CLOCK = getCurrentClockSnapshot()

function demoData(): AppData {
  const today = new Date()
  const moods: Record<string, MoodEntry> = {}
  const tasks: Record<string, boolean> = {}
  const moodNames = ['Amazing','Happy','Happy','Neutral','Amazing','Sad','Happy','Stressed']
  for (let i=0;i<30;i++) {
    const d = new Date(today); d.setDate(today.getDate()-i)
    moods[localDate(d)] = { mood: moodNames[i % moodNames.length], note: '' }
  }
  const todayKey = localDate(today)
  tasks[todayKey+'-water']=true; tasks[todayKey+'-move']=true
  return {
    points: 245,
    achievements: {},
    preferences: {
      name: 'Parth',
      theme: 'Ivory',
      accent: '#829B83',
      moodColors: { ...moodColors },
      gender: 'Prefer not to say',
      cycleTrackingEnabled: false,
    },
    moods,
    tasks,
    journals: { [todayKey]: { id: `journal-${todayKey}`, text: 'Today felt calm and productive. I made space for the things that matter.', gratitude: 'A slow morning, good coffee, and a clear plan.', highlight: 'Completed a focused study session.', createdAt: new Date(todayKey).toISOString(), updatedAt: new Date(todayKey).toISOString() } },
    trackers: [
      { id:'water', name:'Water', category:'Health', color:'#77A6B6', icon:'droplet', target:8, entries:{} },
      { id:'sleep', name:'Sleep', category:'Health', color:'#B9A5CC', icon:'moon', target:8, entries:{ [todayKey]:7 } },
      { id:'move', name:'Movement', category:'Health', color:'#829B83', icon:'footprints', target:30, entries:{ [todayKey]:25 } },
      { id:'study', name:'Study', category:'Learning', color:'#E8B9A7', icon:'book', target:2, entries:{} }
    ],
    goals: [
      { id:'goal-1', title:'Move every day', category:'Health', target:30, end:'2026-01-28', points:100, completed:{} },
      { id:'goal-2', title:'Read 5 books', category:'Learning', target:5, end:'2026-03-28', points:150, completed:{} }
    ],
    workouts: {},
    foodEntries: [],
    periodEntries: [],
  }
}

function emptyAppData(): AppData {
  return {
    trackers: [],
    goals: [],
    moods: {},
    journals: {},
    points: 0,
    tasks: {},
    achievements: {},
    preferences: {
      name: 'You',
      theme: 'Ivory',
      accent: '#829B83',
      moodColors: { ...moodColors },
      gender: 'Prefer not to say',
      cycleTrackingEnabled: false,
    },
    workouts: {},
    foodEntries: [],
    periodEntries: [],
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isLocalDateString(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  const parsed = new Date(Date.UTC(year, month - 1, day))
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day
}

function isTracker(value: unknown): value is Tracker {
  return isRecord(value)
    && typeof value.id === 'string'
    && typeof value.name === 'string'
    && typeof value.category === 'string'
    && typeof value.color === 'string'
    && typeof value.icon === 'string'
    && typeof value.target === 'number'
    && Number.isFinite(value.target)
    && isRecord(value.entries)
    && Object.values(value.entries).every(entry => typeof entry === 'number' && Number.isFinite(entry))
}

function isGoal(value: unknown): value is Goal {
  return isRecord(value)
    && typeof value.id === 'string'
    && typeof value.title === 'string'
    && typeof value.category === 'string'
    && typeof value.target === 'number'
    && Number.isFinite(value.target)
    && typeof value.end === 'string'
    && isRecord(value.completed)
    && Object.values(value.completed).every(completed => typeof completed === 'boolean')
    && typeof value.points === 'number'
    && Number.isFinite(value.points)
}

function isWorkoutEntry(value: unknown): value is WorkoutEntry {
  return isRecord(value)
    && typeof value.didWorkout === 'boolean'
    && (value.category === undefined || workoutCategories.some(category => category === value.category))
    && (value.durationMinutes === undefined
      || (typeof value.durationMinutes === 'number' && Number.isFinite(value.durationMinutes) && value.durationMinutes > 0))
    && (value.note === undefined || typeof value.note === 'string')
}

function isFoodEntry(value: unknown): value is FoodEntry {
  return isRecord(value)
    && typeof value.id === 'string'
    && isLocalDateString(value.date)
    && typeof value.name === 'string'
    && foodCategories.some(category => category === value.category)
    && (value.mealType === undefined || mealTypes.some(mealType => mealType === value.mealType))
    && (value.note === undefined || typeof value.note === 'string')
    && (value.time === undefined || (typeof value.time === 'string' && !Number.isNaN(Date.parse(value.time))))
}

function isPeriodEntry(value: unknown): value is PeriodEntry {
  return isRecord(value)
    && typeof value.id === 'string'
    && isLocalDateString(value.startDate)
    && (value.endDate === null || isLocalDateString(value.endDate))
    && Array.isArray(value.symptoms)
    && value.symptoms.every(symptom => typeof symptom === 'string')
    && typeof value.note === 'string'
}

function normalizeAppData(value: unknown): AppData {
  if (!isRecord(value)) throw new Error('Stored Dayfolio data is not a valid object.')
  const knownFields = ['trackers', 'goals', 'moods', 'journals', 'points', 'tasks', 'achievements', 'preferences', 'workouts', 'foodEntries', 'periodEntries']
  if (!knownFields.some(field => field in value)) {
    throw new Error('Stored Dayfolio data does not match the current dashboard format.')
  }

  const defaults = emptyAppData()
  const preferences = isRecord(value.preferences) ? value.preferences : {}
  const storedMoodColors = isRecord(preferences.moodColors) ? preferences.moodColors : {}
  const moods = isRecord(value.moods) ? value.moods : {}
  const journals = isRecord(value.journals) ? value.journals : {}
  const tasks = isRecord(value.tasks) ? value.tasks : {}
  const achievements = isRecord(value.achievements) ? value.achievements : {}
  const workouts = isRecord(value.workouts) ? value.workouts : {}

  return {
    trackers: Array.isArray(value.trackers) ? value.trackers.filter(isTracker) : [],
    goals: Array.isArray(value.goals) ? value.goals.filter(isGoal) : [],
    moods: Object.fromEntries(Object.entries(moods).filter(
      (entry): entry is [string, MoodEntry] =>
        isRecord(entry[1]) && typeof entry[1].mood === 'string' && typeof entry[1].note === 'string',
    )),
    journals: Object.fromEntries(Object.entries(journals).filter(
      (entry): entry is [string, JournalEntry] =>
        isRecord(entry[1])
        && typeof entry[1].id === 'string'
        && typeof entry[1].text === 'string'
        && typeof entry[1].gratitude === 'string'
        && typeof entry[1].highlight === 'string'
        && typeof entry[1].createdAt === 'string'
        && typeof entry[1].updatedAt === 'string',
    )),
    points: typeof value.points === 'number' && Number.isFinite(value.points) ? value.points : 0,
    tasks: Object.fromEntries(Object.entries(tasks).filter(
      (entry): entry is [string, boolean] => typeof entry[1] === 'boolean',
    )),
    achievements: Object.fromEntries(Object.entries(achievements).filter(
      (entry): entry is [string, AchievementUnlock] =>
        isRecord(entry[1]) && typeof entry[1].earnedAt === 'string',
    )),
    workouts: Object.fromEntries(Object.entries(workouts).filter(
      (entry): entry is [string, WorkoutEntry] => isLocalDateString(entry[0]) && isWorkoutEntry(entry[1]),
    )),
    foodEntries: Array.isArray(value.foodEntries) ? value.foodEntries.filter(isFoodEntry) : [],
    periodEntries: Array.isArray(value.periodEntries) ? value.periodEntries.filter(isPeriodEntry) : [],
    preferences: {
      ...defaults.preferences,
      ...(typeof preferences.name === 'string' ? { name: preferences.name } : {}),
      ...(preferences.theme === 'Ivory' || preferences.theme === 'Lavender' || preferences.theme === 'Midnight'
        ? { theme: preferences.theme }
        : {}),
      ...(typeof preferences.accent === 'string' ? { accent: preferences.accent } : {}),
      ...(preferences.gender === 'Female' || preferences.gender === 'Male' || preferences.gender === 'Prefer not to say' || preferences.gender === 'Other'
        ? { gender: preferences.gender }
        : {}),
      ...(typeof preferences.cycleTrackingEnabled === 'boolean'
        ? { cycleTrackingEnabled: preferences.cycleTrackingEnabled }
        : {}),
      moodColors: {
        ...defaults.preferences.moodColors,
        ...Object.fromEntries(Object.entries(storedMoodColors).filter(
          (entry): entry is [string, string] => typeof entry[1] === 'string',
        )),
      },
    },
  }
}

function appDataFromRecoveryCopy(value: unknown): AppData | null {
  if (value === null) return null
  if (isRecord(value) && value.formatVersion === 1 && 'state' in value) {
    return normalizeAppData(value.state)
  }
  return normalizeAppData(value)
}

function hasConflictingRecords(first: AppData, second: AppData): boolean {
  const valuesConflict = <T,>(a: Record<string, T>, b: Record<string, T>) =>
    Object.keys(a).some(key => key in b && JSON.stringify(a[key]) !== JSON.stringify(b[key]))
  const recordsById = <T extends { id: string }>(records: T[]) =>
    Object.fromEntries(records.map(record => [record.id, record]))
  const preferenceValuesConflict =
    first.preferences.name !== second.preferences.name
    || first.preferences.theme !== second.preferences.theme
    || first.preferences.accent !== second.preferences.accent
    || first.preferences.gender !== second.preferences.gender
    || first.preferences.cycleTrackingEnabled !== second.preferences.cycleTrackingEnabled
    || valuesConflict(first.preferences.moodColors, second.preferences.moodColors)

  return valuesConflict(recordsById(first.trackers), recordsById(second.trackers))
    || valuesConflict(recordsById(first.goals), recordsById(second.goals))
    || valuesConflict(first.moods, second.moods)
    || valuesConflict(first.journals, second.journals)
    || valuesConflict(first.tasks, second.tasks)
    || valuesConflict(first.achievements, second.achievements)
    || valuesConflict(first.workouts, second.workouts)
    || valuesConflict(recordsById(first.foodEntries), recordsById(second.foodEntries))
    || valuesConflict(recordsById(first.periodEntries), recordsById(second.periodEntries))
    || first.points !== second.points
    || preferenceValuesConflict
}

function mergeAppDataSources(
  sources: LegacyStateSources,
  preferredSource: 'indexedDb' | 'localStorage',
): AppData {
  const indexedDbData = sources.indexedDb === null ? null : normalizeAppData(sources.indexedDb)
  const localStorageData = sources.localStorage === null ? null : normalizeAppData(sources.localStorage)
  if (!indexedDbData && !localStorageData) return emptyAppData()
  if (!indexedDbData) return localStorageData!
  if (!localStorageData) return indexedDbData

  const preferred = preferredSource === 'indexedDb' ? indexedDbData : localStorageData
  const secondary = preferredSource === 'indexedDb' ? localStorageData : indexedDbData
  const mergeRecords = <T,>(first: Record<string, T>, second: Record<string, T>) => ({ ...second, ...first })
  const mergeById = <T extends { id: string }>(
    first: T[],
    second: T[],
    merge: (preferredEntry: T, secondaryEntry: T) => T,
  ) => {
    const records = new Map(second.map(record => [record.id, record]))
    for (const record of first) {
      const previous = records.get(record.id)
      records.set(record.id, previous ? merge(record, previous) : record)
    }
    return [...records.values()]
  }

  return {
    ...secondary,
    ...preferred,
    trackers: mergeById(preferred.trackers, secondary.trackers, (first, second) => ({
      ...second, ...first, entries: mergeRecords(first.entries, second.entries),
    })),
    goals: mergeById(preferred.goals, secondary.goals, (first, second) => ({
      ...second, ...first, completed: mergeRecords(first.completed, second.completed),
    })),
    moods: mergeRecords(preferred.moods, secondary.moods),
    journals: mergeRecords(preferred.journals, secondary.journals),
    tasks: mergeRecords(preferred.tasks, secondary.tasks),
    achievements: mergeRecords(preferred.achievements, secondary.achievements),
    workouts: mergeRecords(preferred.workouts, secondary.workouts),
    foodEntries: mergeById(preferred.foodEntries, secondary.foodEntries, (first, second) => ({ ...second, ...first })),
    periodEntries: mergeById(preferred.periodEntries, secondary.periodEntries, (first, second) => ({ ...second, ...first })),
    points: preferred.points,
    preferences: {
      ...secondary.preferences,
      ...preferred.preferences,
      moodColors: mergeRecords(preferred.preferences.moodColors, secondary.preferences.moodColors),
    },
  }
}

function mergeRecoveryCopies(sources: LegacyStateSources): { data: AppData | null; conflicts?: LegacyStateSources } {
  const indexedCopy = appDataFromRecoveryCopy(sources.indexedDb)
  const localCopy = appDataFromRecoveryCopy(sources.localStorage)
  if (!indexedCopy && !localCopy) return { data: null }
  if (!indexedCopy) return { data: localCopy! }
  if (!localCopy) return { data: indexedCopy }

  if (hasConflictingRecords(indexedCopy, localCopy)) {
    return { data: null, conflicts: { indexedDb: indexedCopy, localStorage: localCopy } }
  }
  return {
    data: mergeAppDataSources(
      { indexedDb: indexedCopy, localStorage: localCopy },
      'indexedDb',
    ),
  }
}

function archiveRecoverySources(userId: string, sources: LegacyStateSources): void {
  archiveUserRecoverySources(userId, {
    indexedDb: sources.indexedDb,
    localStorage: sources.localStorage,
  })
}

const achievementDefinitions = {
  'first-entry': { title: 'First Entry', description: 'Complete your first emotional check-in' },
  'three-days': { title: 'Getting Started', description: 'Use the application for 3 days' },
  'seven-day-streak': { title: 'Seven-Day Streak', description: 'Maintain a 7-day activity streak' },
  'consistency-14': { title: 'Consistency', description: 'Maintain a 14-day streak' },
  'journal-5': { title: 'Journal Explorer', description: 'Save 5 journal entries' },
  'journal-10': { title: 'Reflective Soul', description: 'Save 10 journal entries' },
  'emotional-awareness': { title: 'Emotional Awareness', description: 'Complete 20 emotion check-ins' },
  'growing-together': { title: 'Growing Together', description: 'Maintain a 30-day streak' },
} as const

function evaluateAchievements(data: AppData, today: string): Record<string, AchievementUnlock> {
  const moodCount = Object.keys(data.moods).length
  const journalCount = Object.keys(data.journals).filter(date => data.journals[date]?.text?.trim()).length
  const streak = calculateStreak(data.tasks, today)
  const existing = data.achievements || {}
  const next = { ...existing }
  const conditions: Record<string, boolean> = {
    'first-entry': moodCount >= 1,
    'three-days': streak >= 3,
    'seven-day-streak': streak >= 7,
    'consistency-14': streak >= 14,
    'journal-5': journalCount >= 5,
    'journal-10': journalCount >= 10,
    'emotional-awareness': moodCount >= 20,
    'growing-together': streak >= 30,
  }
  Object.entries(conditions).forEach(([code, satisfied]) => {
    if (satisfied && !next[code]) next[code] = { earnedAt: new Date().toISOString() }
  })
  return next
}

function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [authLoading, setAuthLoading] = useState(true)
  const [authNotice, setAuthNotice] = useState('')

  useEffect(() => {
    const client = supabase
    if (!client) {
      setAuthLoading(false)
      return
    }

    let active = true
    const { data: { subscription } } = client.auth.onAuthStateChange((_event, nextSession) => {
      if (!active) return
      setSession(nextSession)
      setAuthLoading(false)
      if (nextSession) setAuthNotice('')
    })

    client.auth.getSession()
      .then(({ data, error }) => {
        if (!active) return
        if (error) {
          setAuthNotice(`Could not restore your session: ${error.message}`)
          return
        }
        setSession(data.session)
      })
      .catch((error: unknown) => {
        if (active) {
          setAuthNotice(error instanceof Error ? error.message : 'Could not restore your session.')
        }
      })
      .finally(() => {
        if (active) setAuthLoading(false)
      })

    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [])

  const signOut = async (): Promise<string | null> => {
    const client = supabase
    if (!client) return 'Supabase authentication is not configured.'

    try {
      const { error } = await client.auth.signOut()
      if (error) return error.message
      setAuthNotice('You have signed out.')
      return null
    } catch (error) {
      return error instanceof Error ? error.message : 'Could not sign out.'
    }
  }

  if (authLoading) {
    return <main className="auth-screen"><div className="auth-card" role="status">Restoring your Dayfolio session…</div></main>
  }
  if (!session) {
    return <AuthScreen configured={supabase !== null} notice={authNotice} />
  }
  return <Dashboard key={session.user.id} userId={session.user.id} onSignOut={signOut} />
}

function Dashboard({ userId, onSignOut }: { userId: string; onSignOut: () => Promise<string | null> }) {
  const [data, setData] = useState<AppData>(emptyAppData)
  const [dataLoaded, setDataLoaded] = useState(false)
  const [cloudState, setCloudState] = useState<'loading' | 'confirmed' | 'recovered' | 'recovery-ready'>('loading')
  const [pendingSourceChoice, setPendingSourceChoice] = useState<PendingSourceChoice | null>(null)
  const [loadError, setLoadError] = useState('')
  const [saveError, setSaveError] = useState('')
  const [cleanupNeedsRetry, setCleanupNeedsRetry] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [isResolvingSource, setIsResolvingSource] = useState(false)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [saveAttempt, setSaveAttempt] = useState(0)
  const [view, setView] = useState<View>('Overview')
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false)
  const [clock, setClock] = useState(INITIAL_CLOCK)
  const [year, setYear] = useState(INITIAL_CLOCK.year)
  const [checkIn, setCheckIn] = useState(false)
  const [selectedMood, setSelectedMood] = useState('Happy')
  const [toast, setToast] = useState('')
  const [createTracker, setCreateTracker] = useState(false)
  const [createGoal, setCreateGoal] = useState(false)
  const [checkInDate, setCheckInDate] = useState(INITIAL_CLOCK.today)
  const previousClockDate = useRef(INITIAL_CLOCK.today)
  const previousClockYear = useRef(INITIAL_CLOCK.year)
  const lastPersistedData = useRef<string | null>(null)
  const lastLocalData = useRef<string | null>(null)
  const forceSave = useRef(false)
  const isMounted = useRef(true)
  const pendingSaveTimer = useRef<number | null>(null)

  useEffect(() => {
    isMounted.current = true
    return () => { isMounted.current = false }
  }, [])

  useEffect(() => {
    let cancelled = false
    const client = supabase
    setDataLoaded(false)
    setCloudState('loading')
    setLoadError('')
    setSaveError('')
    setCleanupNeedsRetry(false)
    setPendingSourceChoice(null)

    const load = async () => {
      let row: { app_data: unknown; updated_at?: unknown } | null = null
      let cloudError = ''
      if (!client) {
        cloudError = 'Supabase is not configured. Configure the URL and publishable key, then reload.'
      } else {
        await waitForUserSaves(userId)
        try {
          const result = await client
            .from('dayfolio_state')
            .select('app_data,updated_at')
            .eq('user_id', userId)
            .maybeSingle()
          if (result.error) cloudError = `Could not confirm your cloud data: ${result.error.message}`
          else row = result.data
        } catch (error) {
          cloudError = `Could not confirm your cloud data: ${error instanceof Error ? error.message : 'the request failed.'}`
        }
      }

      if (cloudError) {
        const recoverySources = await readUserRecoverySources(userId)
        const recovery = mergeRecoveryCopies(recoverySources)
        if (recovery.conflicts) {
          archiveRecoverySources(userId, recoverySources)
          setPendingSourceChoice({
            sources: recovery.conflicts,
            labels: { indexedDb: 'IndexedDB recovery copy', localStorage: 'localStorage recovery copy' },
            purpose: 'recovery',
            cloudStateAfterChoice: 'recovered',
          })
          setLoadError(recoverySources.readErrors.length
            ? `${cloudError} Recovery copies were only partially readable: ${recoverySources.readErrors.join('; ')}`
            : cloudError)
          return
        }
        if (!recovery.data) {
          const recoveryError = recoverySources.readErrors.length
            ? ` Recovery storage errors: ${recoverySources.readErrors.join('; ')}.`
            : ' No account-scoped recovery copy was available.'
          throw new Error(`${cloudError}${recoveryError}`)
        }
        const recoveredSnapshot = JSON.stringify(recovery.data)
        lastLocalData.current = recoveredSnapshot
        setData(recovery.data)
        setCloudState('recovered')
        setDataLoaded(true)
        const partialWarning = recoverySources.readErrors.length
          ? ` Some local storage was unreadable: ${recoverySources.readErrors.join('; ')}.`
          : ''
        setLoadError(`${cloudError}${partialWarning} Showing your local recovery copy; it is not confirmed in Supabase.`)
        return
      }

      if (row) {
        const remoteState = normalizeAppData(row.app_data)
        try {
          const owner = await getLegacyStateOwner()
          if (owner === userId) {
            const currentLegacySources = await readLegacyAppStateSources()
            const hasLegacyData = currentLegacySources.indexedDb !== null || currentLegacySources.localStorage !== null
            if (hasLegacyData) {
              const archive = readLegacyStateArchives(userId).find(candidate =>
                (currentLegacySources.indexedDb === null
                  || JSON.stringify(candidate.sources.indexedDb) === JSON.stringify(currentLegacySources.indexedDb))
                && (currentLegacySources.localStorage === null
                  || JSON.stringify(candidate.sources.localStorage) === JSON.stringify(currentLegacySources.localStorage)))
              if (!archive) {
                throw new Error('Legacy local data differs from its archived migration copy; it was retained.')
              }
              await clearLegacyAppStateSources(archive.sources)
            }
          }
        } catch (cleanupError) {
          setCleanupNeedsRetry(true)
          setSaveError(cleanupError instanceof Error
            ? cleanupError.message
            : 'Legacy local data could not be safely cleaned up and was retained.')
        }
        if (cancelled) return
        let recoverySources: Awaited<ReturnType<typeof readUserRecoverySources>> | null = null
        try {
          recoverySources = await readUserRecoverySources(userId)
        } catch (recoveryError) {
          setSaveError(recoveryError instanceof Error
            ? `Cloud data loaded, but local recovery copies could not be checked: ${recoveryError.message}`
            : 'Cloud data loaded, but local recovery copies could not be checked.')
        }
        if (recoverySources && recoverySources.readErrors.length) {
          setSaveError(`Cloud data loaded. A local recovery copy could not be fully checked: ${recoverySources.readErrors.join('; ')}. It was not applied.`)
        } else if (recoverySources) {
          const recovery = mergeRecoveryCopies(recoverySources)
          const updatedAt = typeof row.updated_at === 'string' ? row.updated_at : null
          if (recovery.conflicts) {
            archiveRecoverySources(userId, recoverySources)
            setPendingSourceChoice({
              sources: recovery.conflicts,
              labels: { indexedDb: 'IndexedDB recovery copy', localStorage: 'localStorage recovery copy' },
              purpose: 'cloud-conflict',
              additionalState: remoteState,
              cloudUpdatedAt: updatedAt,
            })
            setLoadError('')
            return
          }
          if (recovery.data && JSON.stringify(recovery.data) !== JSON.stringify(remoteState)) {
            archiveRecoverySources(userId, recoverySources)
            setPendingSourceChoice({
              sources: { indexedDb: remoteState, localStorage: recovery.data },
              labels: { indexedDb: 'Confirmed Supabase data', localStorage: 'Local recovery copy (not synced)' },
              purpose: 'cloud-conflict',
              cloudChoiceStage: true,
              cloudUpdatedAt: updatedAt,
            })
            setLoadError('')
            return
          }
        }
        if (cancelled) return
        const serializedRemote = JSON.stringify(remoteState)
        lastPersistedData.current = serializedRemote
        lastLocalData.current = serializedRemote
        setData(remoteState)
        setCloudState('confirmed')
        setDataLoaded(true)
        return
      }

      const recoverySources = await readUserRecoverySources(userId)
      const recovery = mergeRecoveryCopies(recoverySources)
      let sources: LegacyStateSources
      let owner: string | null
      try {
        sources = await readLegacyAppStateSources()
        owner = await getLegacyStateOwner()
      } catch (error) {
        const legacyError = error instanceof Error ? error.message : 'Legacy browser storage could not be inspected.'
        if (recovery.conflicts) {
          archiveRecoverySources(userId, recoverySources)
          setPendingSourceChoice({
            sources: recovery.conflicts,
            labels: { indexedDb: 'IndexedDB recovery copy', localStorage: 'localStorage recovery copy' },
            purpose: 'recovery',
            cloudStateAfterChoice: 'recovered',
          })
          setLoadError(`Supabase has no row, but ${legacyError} No local recovery copy will be synced until all local sources can be checked.`)
          return
        }
        if (recovery.data) {
          if (recoverySources.readErrors.length) {
            const serializedRecovery = JSON.stringify(recovery.data)
            lastLocalData.current = serializedRecovery
            setData(recovery.data)
            setCloudState('recovered')
            setDataLoaded(true)
            setLoadError(`Some recovery storage was unreadable: ${recoverySources.readErrors.join('; ')}. Cloud saves are paused until both local copies can be checked.`)
            return
          }
          const serializedRecovery = JSON.stringify(recovery.data)
          lastLocalData.current = serializedRecovery
          setData(recovery.data)
          setCloudState('recovered')
          setDataLoaded(true)
          setLoadError(`Supabase has no row, but ${legacyError} Showing your account recovery copy; cloud saves are paused.`)
          return
        }
        throw new Error(`Supabase has no row, and ${legacyError} No account recovery copy was available.`)
      }
      const mayClaimLegacyState = owner === null || owner === userId
      const hasLegacyState = sources.indexedDb !== null || sources.localStorage !== null

      if (recoverySources.readErrors.length) {
        const warning = `Recovery storage was only partially readable: ${recoverySources.readErrors.join('; ')}.`
        if (recovery.conflicts) {
          archiveRecoverySources(userId, recoverySources)
          setPendingSourceChoice({
            sources: recovery.conflicts,
            labels: { indexedDb: 'IndexedDB recovery copy', localStorage: 'localStorage recovery copy' },
            purpose: 'recovery',
            cloudStateAfterChoice: 'recovered',
          })
          setLoadError(`${warning} Legacy data was retained and will not be synced until all recovery copies can be checked.`)
          return
        }
        if (recovery.data) {
          const serializedRecovery = JSON.stringify(recovery.data)
          lastLocalData.current = serializedRecovery
          setData(recovery.data)
          setCloudState('recovered')
          setDataLoaded(true)
          setLoadError(`${warning} Legacy data was retained; cloud saves are paused until both recovery copies can be checked.`)
          return
        }
        throw new Error(`${warning} No readable account recovery copy was available. Existing data was not changed.`)
      }

      if (mayClaimLegacyState && hasLegacyState) {
        if (owner === null) await claimLegacyState(userId)
        archiveLegacyState(userId, sources)

        const legacyHasConflicts = sources.indexedDb !== null
          && sources.localStorage !== null
          && hasConflictingRecords(normalizeAppData(sources.indexedDb), normalizeAppData(sources.localStorage))
        if (legacyHasConflicts) {
          if (recovery.conflicts) {
            archiveRecoverySources(userId, recoverySources)
            setPendingSourceChoice({
              sources,
              labels: { indexedDb: 'IndexedDB copy', localStorage: 'localStorage copy' },
              purpose: 'migration',
              legacySourcesToClear: sources,
              followupSources: recovery.conflicts,
              followupLabels: { indexedDb: 'IndexedDB recovery copy', localStorage: 'localStorage recovery copy' },
            })
            return
          }
          setPendingSourceChoice({
            sources,
            labels: { indexedDb: 'IndexedDB copy', localStorage: 'localStorage copy' },
            purpose: 'migration',
            legacySourcesToClear: sources,
            additionalState: recovery.data ?? undefined,
          })
          return
        }

        let initialState = hasLegacyState ? mergeAppDataSources(sources, 'indexedDb') : emptyAppData()
        if (recovery.conflicts) {
          archiveRecoverySources(userId, recoverySources)
          setPendingSourceChoice({
            sources: recovery.conflicts,
            labels: { indexedDb: 'IndexedDB recovery copy', localStorage: 'localStorage recovery copy' },
            purpose: 'migration',
            legacySourcesToClear: sources,
            additionalState: initialState,
          })
          return
        }
        if (recovery.data) {
          if (hasConflictingRecords(initialState, recovery.data)) {
            setPendingSourceChoice({
              sources: { indexedDb: initialState, localStorage: recovery.data },
              labels: { indexedDb: 'Original local data', localStorage: 'Account recovery copy' },
              purpose: 'migration',
              legacySourcesToClear: sources,
            })
            return
          }
          initialState = mergeAppDataSources(
            { indexedDb: initialState, localStorage: recovery.data },
            'indexedDb',
          )
        }

        if (cancelled) return
        const migrationResult = await enqueueUserSave(
          userId,
          () => cancelled
            ? Promise.reject(new Error('The account changed before local migration was sent.'))
            : createCloudStateIfAbsent(userId, initialState),
        )
        if (migrationResult.inserted) {
          try {
            await clearLegacyAppStateSources(sources)
          } catch (cleanupError) {
            setCleanupNeedsRetry(true)
            setSaveError(cleanupError instanceof Error ? cleanupError.message : 'Legacy data was retained because cleanup could not be verified.')
          }
        } else {
          setCleanupNeedsRetry(true)
          setSaveError('A cloud row already existed, so it was kept unchanged. Your local migration copy remains archived and was not cleared.')
        }
        if (cancelled) return
        initialState = migrationResult.state
        const serializedInitial = JSON.stringify(initialState)
        lastPersistedData.current = serializedInitial
        lastLocalData.current = serializedInitial
        setData(initialState)
        setCloudState('confirmed')
        setDataLoaded(true)
        return
      }

      if (cancelled) return
      if (recovery.conflicts) {
        archiveRecoverySources(userId, recoverySources)
        setPendingSourceChoice({
          sources: recovery.conflicts,
          labels: { indexedDb: 'IndexedDB recovery copy', localStorage: 'localStorage recovery copy' },
          purpose: 'recovery',
          cloudStateAfterChoice: 'recovery-ready',
        })
        return
      }
      if (recovery.data) {
        const serializedRecovery = JSON.stringify(recovery.data)
        lastLocalData.current = serializedRecovery
        setData(recovery.data)
        setCloudState('recovery-ready')
        setDataLoaded(true)
        setLoadError('Supabase confirmed that no row exists. Your account recovery copy has not been uploaded.')
        return
      }
      if (hasLegacyState && !mayClaimLegacyState) {
        throw new Error('Legacy data belongs to a different account. It was retained and was not imported.')
      }
      const initialState = emptyAppData()
      const serializedInitial = JSON.stringify(initialState)
      lastPersistedData.current = serializedInitial
      lastLocalData.current = serializedInitial
      setData(initialState)
      setCloudState('confirmed')
      setDataLoaded(true)
    }

    load().catch((error: unknown) => {
      if (!cancelled) {
        setLoadError(error instanceof Error ? error.message : 'Dayfolio data could not be loaded.')
      }
    })
    return () => { cancelled = true }
  }, [userId, loadAttempt])

  useEffect(() => {
    if (!dataLoaded || cloudState === 'loading') return
    const snapshot = data
    const serialized = JSON.stringify(snapshot)
    const shouldForceSave = forceSave.current
    const isRecovery = cloudState === 'recovered' || cloudState === 'recovery-ready'
    const lastSavedSnapshot = isRecovery ? lastLocalData.current : lastPersistedData.current
    if (serialized === lastSavedSnapshot && !shouldForceSave) return
    forceSave.current = false

    let cancelled = false
    const timeout = window.setTimeout(() => {
      pendingSaveTimer.current = null
      void enqueueUserSave(userId, async () => {
        if (cancelled) return
        setIsSaving(true)
        let localCopyError = ''
        try {
          if (isRecovery) {
            await saveUserAppState(userId, snapshot)
            if (cancelled) return
            lastLocalData.current = serialized
            setSaveError('')
            return
          }

          try {
            await saveUserAppState(userId, snapshot)
          } catch (error) {
            localCopyError = error instanceof Error ? error.message : 'The local recovery copy could not be saved.'
          }
          if (cancelled) return
          await writeCloudState(userId, snapshot)
          if (cancelled) return
          lastPersistedData.current = serialized
          lastLocalData.current = serialized
          setSaveError(localCopyError ? `Cloud data was saved, but ${localCopyError}` : '')
        } catch (error) {
          if (!cancelled) {
            const message = error instanceof Error ? error.message : 'Your changes could not be saved.'
            setSaveError(localCopyError ? `${message} The local recovery copy also failed: ${localCopyError}` : message)
          }
        } finally {
          if (!cancelled) setIsSaving(false)
        }
      })
    }, shouldForceSave ? 0 : 400)

    pendingSaveTimer.current = timeout
    return () => {
      cancelled = true
      window.clearTimeout(timeout)
      if (pendingSaveTimer.current === timeout) pendingSaveTimer.current = null
    }
  }, [cloudState, data, dataLoaded, saveAttempt, userId])
  useEffect(() => {
    setData(current => {
      const achievements = evaluateAchievements(current, clock.today)
      if (Object.keys(achievements).length === Object.keys(current.achievements || {}).length) return current
      const newCode = Object.keys(achievements).find(code => !current.achievements?.[code])
      if (newCode) {
        const definition = achievementDefinitions[newCode as keyof typeof achievementDefinitions]
        window.setTimeout(() => setToast(`Achievement unlocked: ${definition.title}`), 0)
      }
      return { ...current, achievements }
    })
  }, [data.moods, data.journals, data.tasks, data.goals, clock.today])
  useEffect(() => {
    const refreshClock = () => setClock(getCurrentClockSnapshot())
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') refreshClock()
    }
    const interval = window.setInterval(refreshClock, 60_000)
    document.addEventListener('visibilitychange', refreshWhenVisible)
    return () => {
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', refreshWhenVisible)
    }
  }, [])
  useEffect(() => {
    const previousDate = previousClockDate.current
    previousClockDate.current = clock.today
    if (previousDate !== clock.today) {
      setCheckInDate(selectedDate => selectedDate === previousDate ? clock.today : selectedDate)
    }
  }, [clock.today])
  useEffect(() => {
    const previousYear = previousClockYear.current
    previousClockYear.current = clock.year
    if (previousYear !== clock.year) {
      setYear(selectedYear => selectedYear === previousYear ? clock.year : selectedYear)
    }
  }, [clock.year])
  useEffect(() => {
    document.documentElement.dataset.theme = data.preferences.theme
    document.documentElement.style.setProperty('--accent', data.preferences.accent)
    document.documentElement.style.setProperty('--sage', data.preferences.accent)
  }, [data.preferences])
  useEffect(() => { if (!toast) return; const t=setTimeout(()=>setToast(''),2400); return()=>clearTimeout(t) }, [toast])

  const resolveSourceChoice = async (preferredSource: 'indexedDb' | 'localStorage') => {
    const pending = pendingSourceChoice
    if (!pending || isResolvingSource) return
    setIsResolvingSource(true)
    setSaveError('')
    try {
      let selectedState = mergeAppDataSources(pending.sources, preferredSource)
      if (pending.purpose === 'cloud-conflict' && pending.additionalState) {
        setPendingSourceChoice({
          sources: { indexedDb: pending.additionalState, localStorage: selectedState },
          labels: { indexedDb: 'Confirmed Supabase data', localStorage: 'Local recovery copy (not synced)' },
          purpose: 'cloud-conflict',
          cloudChoiceStage: true,
          cloudUpdatedAt: pending.cloudUpdatedAt,
        })
        return
      }

      if (pending.purpose === 'cloud-conflict' && pending.cloudChoiceStage) {
        const cloudState = normalizeAppData(pending.sources.indexedDb)
        const recoveryState = normalizeAppData(pending.sources.localStorage)
        archiveRecoverySources(userId, pending.sources)

        if (preferredSource === 'indexedDb') {
          try {
            await enqueueUserSave(userId, () => saveUserAppState(userId, cloudState))
            lastLocalData.current = JSON.stringify(cloudState)
          } catch (error) {
            setSaveError(`Cloud data was kept. ${error instanceof Error ? error.message : 'The recovery copy could not be refreshed.'}`)
          }
          const serializedCloud = JSON.stringify(cloudState)
          lastPersistedData.current = serializedCloud
          setData(cloudState)
          setCloudState('confirmed')
          setLoadError('Cloud data was kept. The differing local recovery copy was archived and not applied.')
          setDataLoaded(true)
          setPendingSourceChoice(null)
          return
        }

        const result = await enqueueUserSave(
          userId,
          () => replaceCloudStateIfUnchanged(userId, cloudState, pending.cloudUpdatedAt ?? null, recoveryState),
        )
        if (result.replaced) {
          try {
            await enqueueUserSave(userId, () => saveUserAppState(userId, result.state))
            lastLocalData.current = JSON.stringify(result.state)
          } catch (error) {
            setSaveError(`Recovery data reached Supabase, but ${error instanceof Error ? error.message : 'its local copy could not be refreshed.'}`)
          }
          lastPersistedData.current = JSON.stringify(result.state)
          setData(result.state)
          setCloudState('confirmed')
          setLoadError('The selected recovery copy replaced the cloud data after your confirmation.')
        } else {
          lastPersistedData.current = JSON.stringify(result.state)
          setData(result.state)
          setCloudState('confirmed')
          setLoadError('Cloud data changed during review. It was kept; the local recovery copy remains archived and was not applied.')
        }
        setDataLoaded(true)
        setPendingSourceChoice(null)
        return
      }

      if (pending.followupSources && pending.followupLabels) {
        setPendingSourceChoice({
          sources: pending.followupSources,
          labels: pending.followupLabels,
          purpose: 'migration',
          legacySourcesToClear: pending.legacySourcesToClear,
          additionalState: selectedState,
        })
        return
      }
      if (pending.additionalState) {
        if (hasConflictingRecords(selectedState, pending.additionalState)) {
          setPendingSourceChoice({
            sources: { indexedDb: selectedState, localStorage: pending.additionalState },
            labels: { indexedDb: 'Selected local source', localStorage: 'Account recovery copy' },
            purpose: pending.purpose,
            legacySourcesToClear: pending.legacySourcesToClear,
            cloudStateAfterChoice: pending.cloudStateAfterChoice,
          })
          return
        }
        selectedState = mergeAppDataSources(
          { indexedDb: selectedState, localStorage: pending.additionalState },
          'indexedDb',
        )
      }

      if (pending.purpose === 'recovery') {
        archiveUserRecoverySources(userId, pending.sources)
        const serializedRecovery = JSON.stringify(selectedState)
        lastLocalData.current = serializedRecovery
        setData(selectedState)
        setCloudState(pending.cloudStateAfterChoice ?? 'recovered')
        setDataLoaded(true)
        setPendingSourceChoice(null)
        return
      }

      if (!supabase) throw new Error('Supabase is not configured; both local sources remain preserved.')
      const migrationResult = await enqueueUserSave(
        userId,
        () => isMounted.current
          ? createCloudStateIfAbsent(userId, selectedState)
          : Promise.reject(new Error('The account changed before migration was sent.')),
      )
      if (migrationResult.inserted && pending.legacySourcesToClear) {
        try {
          await clearLegacyAppStateSources(pending.legacySourcesToClear)
        } catch (cleanupError) {
          setCleanupNeedsRetry(true)
          setSaveError(cleanupError instanceof Error ? cleanupError.message : 'Legacy data was retained because cleanup could not be verified.')
        }
      } else if (!migrationResult.inserted) {
        setCleanupNeedsRetry(true)
        setSaveError('A cloud row already existed, so it was kept unchanged. The local copies remain archived and were not cleared.')
      }

      const serializedCloud = JSON.stringify(migrationResult.state)
      lastPersistedData.current = serializedCloud
      lastLocalData.current = serializedCloud
      setData(migrationResult.state)
      setCloudState('confirmed')
      setDataLoaded(true)
      setPendingSourceChoice(null)
      setLoadError('')
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'The selected data could not be safely recovered.')
    } finally {
      if (isMounted.current) setIsResolvingSource(false)
    }
  }

  const syncRecoveryCopy = async () => {
    if (cloudState !== 'recovery-ready' || isSaving) return
    const snapshot = data
    setIsSaving(true)
    setSaveError('')
    try {
      let localCopyError = ''
      const result = await enqueueUserSave(
        userId,
        async () => {
          if (!isMounted.current) throw new Error('The account changed before recovery sync was sent.')
          try {
            await saveUserAppState(userId, snapshot)
          } catch (error) {
            localCopyError = error instanceof Error ? error.message : 'The local recovery copy could not be refreshed.'
          }
          if (!isMounted.current) throw new Error('The account changed before recovery sync was sent.')
          return createCloudStateIfAbsent(userId, snapshot)
        },
      )
      if (!isMounted.current) return

      if (result.inserted) {
        if (localCopyError) setSaveError(`Recovery data reached Supabase, but ${localCopyError}`)
        lastPersistedData.current = JSON.stringify(result.state)
        lastLocalData.current = JSON.stringify(result.state)
        setData(result.state)
        setCloudState('confirmed')
        setLoadError('')
      } else {
        lastPersistedData.current = JSON.stringify(result.state)
        setData(result.state)
        setCloudState('confirmed')
        setLoadError(
          `A cloud row appeared before recovery sync. Cloud data was kept; the local recovery copy was not uploaded.${localCopyError ? ` ${localCopyError}` : ''}`,
        )
      }
    } catch (error) {
      if (isMounted.current) {
        setSaveError(error instanceof Error ? error.message : 'Recovery data could not be synced. The local copy was retained.')
      }
    } finally {
      if (isMounted.current) setIsSaving(false)
    }
  }

  const retryCloudLoad = async () => {
    if (cloudState === 'recovered' || cloudState === 'recovery-ready') {
      const currentSnapshot = data
      try {
        await enqueueUserSave(userId, () => saveUserAppState(userId, currentSnapshot))
        if (!isMounted.current) return
        lastLocalData.current = JSON.stringify(currentSnapshot)
      } catch (error) {
        if (isMounted.current) {
          setSaveError(error instanceof Error ? error.message : 'The local recovery copy could not be saved.')
        }
        return
      }
    }
    setLoadError('')
    setLoadAttempt(attempt => attempt + 1)
  }

  if (pendingSourceChoice) {
    const reviewingCloudConflict = pendingSourceChoice.purpose === 'cloud-conflict'
    const selectingCloudVersion = reviewingCloudConflict && pendingSourceChoice.cloudChoiceStage
    return (
      <main className="auth-screen">
        <section className="auth-card" aria-labelledby="source-choice-title">
          <div className="auth-brand"><span><Sparkles size={18} /></span> DAYFOLIO</div>
          <h1 id="source-choice-title">
            {reviewingCloudConflict ? 'Cloud and recovery data differ' : 'Choose which copy wins conflicts'}
          </h1>
          <p className="auth-description">
            {reviewingCloudConflict
              ? selectingCloudVersion
                ? 'Keeping the confirmed cloud copy does not apply local changes. Choosing the local recovery copy explicitly replaces the cloud data, but only if the cloud row has not changed since this review. Both copies are archived first.'
                : 'The recovery stores disagree. Choose which local copy to review against confirmed cloud data. Nothing will be uploaded until you explicitly choose to replace the cloud copy.'
              : 'These sources disagree, and no reliable timestamp identifies the newer edits. Non-conflicting records will be merged. Both original copies are preserved. Your selection applies only where records conflict.'}
          </p>
          {loadError && <p className="auth-message auth-error" role="alert">{loadError}</p>}
          {saveError && <p className="auth-message auth-error" role="alert">{saveError}</p>}
          <button
            className="primary-button auth-submit"
            disabled={isResolvingSource}
            onClick={() => void resolveSourceChoice('indexedDb')}
          >
            {isResolvingSource
              ? 'Preserving your data…'
              : selectingCloudVersion
                ? `Keep ${pendingSourceChoice.labels.indexedDb}`
                : `Prefer ${pendingSourceChoice.labels.indexedDb}`}
          </button>
          <button
            className="secondary-button auth-submit"
            disabled={isResolvingSource}
            onClick={() => void resolveSourceChoice('localStorage')}
          >
            {selectingCloudVersion
              ? `Replace cloud with ${pendingSourceChoice.labels.localStorage}`
              : `Prefer ${pendingSourceChoice.labels.localStorage}`}
          </button>
          {pendingSourceChoice.purpose === 'recovery' && (
            <button className="auth-switch" onClick={retryCloudLoad}>Retry cloud load instead</button>
          )}
        </section>
      </main>
    )
  }

  if (!dataLoaded) {
    return (
      <main className="auth-screen">
        <section className="auth-card" aria-live="polite">
          <div className="auth-brand"><span><Sparkles size={18} /></span> DAYFOLIO</div>
          {loadError
            ? <>
                <h1>Your data could not be loaded</h1>
                <p className="auth-message auth-error" role="alert">{loadError}</p>
              <button className="primary-button auth-submit" onClick={retryCloudLoad}>Retry</button>
                <button className="auth-switch" onClick={() => void onSignOut()}>Sign out</button>
              </>
            : <p role="status">Loading your personal Dayfolio…</p>}
        </section>
      </main>
    )
  }

  const { today, greeting: greet, dayOfYear, todayLabel } = clock
  const todayMood = data.moods[today]?.mood

  const saveMood = () => {
    const key = checkInDate + '-checkin'
    const awardedKey = key + '-awarded'
    setData(d => {
      const alreadyAwarded = d.tasks[awardedKey]
      return {
        ...d,
        moods: { ...d.moods, [checkInDate]: { mood: selectedMood, note: d.moods[checkInDate]?.note || '' } },
        tasks: { ...d.tasks, [key]: true, [awardedKey]: true },
        points: alreadyAwarded ? d.points : d.points + 5
      }
    })
    setCheckIn(false); setToast('Mood saved')
  }

  const toggleTask = (id: string) => {
    const key = `${today}-${id}`
    const transition = toggleTaskCompletion(data.tasks, data.points, key)
    setData(current => {
      const latest = toggleTaskCompletion(current.tasks, current.points, key)
      return { ...current, tasks: latest.tasks, points: latest.points }
    })
    if (transition.awardedPoints) setToast('+5 Bloom Points')
  }

  const taskKeys=['water','move','study','journal']
  const completedCount=taskKeys.filter(id=>data.tasks[today+'-'+id]).length
  const completion=Math.round(completedCount/taskKeys.length*100)
  const streak = calculateStreak(data.tasks, today)
  const visibleNav = nav.filter(([, label]) => label !== 'Period Tracker' || data.preferences.cycleTrackingEnabled)
  const mobileNavLabels = ['Overview', 'Wellness', 'Workout', 'Food', 'Settings']
  const mobileNav = visibleNav.filter(([, label]) => mobileNavLabels.includes(label))
  const mobileMoreNav = visibleNav.filter(([, label]) => !mobileNavLabels.includes(label))

  const resetData=()=>{
    if (!window.confirm('Replace all saved Dayfolio records with the sample data? This cannot be undone.')) return
    setData(demoData())
    setToast('Demo data restored')
  }
  const updatePreferences = (patch: Partial<Preferences>, persistImmediately = false) => {
    if (patch.cycleTrackingEnabled === false && view === 'Period Tracker') setView('Settings')
    setData(current => ({ ...current, preferences: { ...current.preferences, ...patch } }))
    if (persistImmediately) {
      forceSave.current = true
      setSaveAttempt(attempt => attempt + 1)
    }
  }
  const saveWorkout = (date: string, entry: WorkoutEntry) => {
    setData(current => ({ ...current, workouts: { ...current.workouts, [date]: entry } }))
  }
  const deleteWorkout = (date: string) => {
    setData(current => {
      const workouts = { ...current.workouts }
      delete workouts[date]
      return { ...current, workouts }
    })
  }
  const saveFoodEntry = (entry: FoodEntry) => {
    setData(current => ({
      ...current,
      foodEntries: current.foodEntries.some(existing => existing.id === entry.id)
        ? current.foodEntries.map(existing => existing.id === entry.id ? entry : existing)
        : [...current.foodEntries, entry],
    }))
  }
  const deleteFoodEntry = (id: string) => {
    setData(current => ({ ...current, foodEntries: current.foodEntries.filter(entry => entry.id !== id) }))
  }
  const savePeriodEntry = (entry: PeriodEntry) => {
    setData(current => ({
      ...current,
      periodEntries: current.periodEntries.some(existing => existing.id === entry.id)
        ? current.periodEntries.map(existing => existing.id === entry.id ? entry : existing)
        : [...current.periodEntries, entry],
    }))
  }
  const deletePeriodEntry = (id: string) => {
    setData(current => ({ ...current, periodEntries: current.periodEntries.filter(entry => entry.id !== id) }))
  }

  const retrySave = () => {
    forceSave.current = true
    setSaveAttempt(attempt => attempt + 1)
  }
  const handleSignOut = async () => {
    if (pendingSaveTimer.current !== null) {
      window.clearTimeout(pendingSaveTimer.current)
      pendingSaveTimer.current = null
    }

    if (dataLoaded) {
      const snapshot = data
      const serialized = JSON.stringify(snapshot)
      let localCopyError = ''
      setIsSaving(true)
      try {
        await enqueueUserSave(userId, async () => {
          if (!isMounted.current) throw new Error('The account changed before sign-out could save your changes.')
          try {
            await saveUserAppState(userId, snapshot)
          } catch (error) {
            localCopyError = error instanceof Error ? error.message : 'The local recovery copy could not be saved.'
          }
          if (!isMounted.current) throw new Error('The account changed before sign-out could save your changes.')

          if (cloudState === 'confirmed' && serialized !== lastPersistedData.current) {
            await writeCloudState(userId, snapshot)
          } else if (cloudState !== 'confirmed' && localCopyError) {
            throw new Error(localCopyError)
          }
        })
        if (!isMounted.current) return
        if (cloudState === 'confirmed') {
          if (serialized !== lastPersistedData.current) lastPersistedData.current = serialized
          if (!localCopyError) lastLocalData.current = serialized
        } else {
          lastLocalData.current = serialized
        }
      } catch (error) {
        if (isMounted.current) {
          const message = error instanceof Error ? error.message : 'Your latest changes could not be safely saved.'
          setSaveError(`Sign out paused to protect your changes. ${message}${localCopyError ? ` Local recovery also failed: ${localCopyError}` : ''}`)
          setIsSaving(false)
        }
        return
      }
      if (isMounted.current) setIsSaving(false)
    }

    const error = await onSignOut()
    if (error) setToast(`Sign out failed: ${error}`)
  }

  return <div className="app-shell">
    <aside className="sidebar">
      <div className="brand"><div className="brand-mark"><Sparkles size={18}/></div><span>DAYFOLIO</span></div>
      <nav>{visibleNav.map(([Icon,label]) => <button key={label} className={view===label?'active':''} onClick={()=>setView(label)}><Icon size={19}/><span>{label}</span></button>)}</nav>
      <div className="sidebar-bottom">
        <button className="checkin-button" onClick={()=>{setCheckInDate(today);setCheckIn(true)}}><Plus size={18}/> Daily check-in</button>
        <div className="profile"><div className="avatar">{data.preferences.name.charAt(0).toUpperCase() || 'P'}</div><div><strong>{data.preferences.name}</strong><small>Blooming · {data.points} pts</small></div><MoreHorizontal size={18}/><button className="profile-sign-out" aria-label="Sign out" onClick={()=>void handleSignOut()}><LogOut size={16}/></button></div>
      </div>
    </aside>

    <main>
      <header className="topbar">
        <div className="mobile-brand"><Sparkles size={17}/> DAYFOLIO</div>
        <div className="top-actions"><button className="icon-button" aria-label="Open journal search" onClick={()=>setView('Daily Journal')}><Search size={18}/></button><button className="points-pill"><Flame size={16}/> {data.points} pts</button><button className="icon-button" aria-label="Sign out" onClick={()=>void handleSignOut()}><LogOut size={18}/></button></div>
      </header>

      <div className="page">
        {cloudState === 'recovered' && (
          <p className="auth-message auth-error" role="alert">
            <strong>LOCAL RECOVERY COPY — NOT CONFIRMED IN SUPABASE.</strong>{' '}
            {loadError} Cloud saves are paused. Your edits are saved only to this account’s local recovery copy.
            {' '}<button type="button" className="auth-retry" onClick={retryCloudLoad}>Retry cloud load</button>
          </p>
        )}
        {cloudState === 'recovery-ready' && (
          <p className="auth-message auth-error" role="alert">
            <strong>UNSYNCED RECOVERY COPY.</strong>{' '}
            {loadError || 'Supabase confirmed that this account has no saved row.'} This copy has not been uploaded.
            {' '}<button type="button" className="auth-retry" onClick={() => void syncRecoveryCopy()} disabled={isSaving}>Sync recovery copy</button>
            {' '}<button type="button" className="auth-retry" onClick={retryCloudLoad}>Retry cloud load</button>
          </p>
        )}
        {cloudState === 'confirmed' && loadError && (
          <p className="auth-message auth-error" role="alert">{loadError}</p>
        )}
        {saveError && (
          <p className="auth-message auth-error" role="alert">
            {saveError}{' '}
            <button
              type="button"
              className="auth-retry"
              onClick={cleanupNeedsRetry ? retryCloudLoad : retrySave}
            >
              {cleanupNeedsRetry
                ? 'Retry legacy cleanup'
                : cloudState === 'recovered' || cloudState === 'recovery-ready'
                  ? 'Retry local save'
                  : 'Retry sync'}
            </button>
          </p>
        )}
        {isSaving && <p className="auth-message" role="status">Syncing your changes…</p>}
        {view==='Overview' && <Overview data={data} streak={streak} greet={greet} todayLabel={todayLabel} dayOfYear={dayOfYear} completion={completion} completedCount={completedCount} today={today} todayMood={todayMood} taskKeys={taskKeys} toggleTask={toggleTask} setView={setView}/>}
        {view==='Wellness' && <WellnessSection data={data} today={today} taskKeys={taskKeys} onNavigate={setView} showPeriodLink={data.preferences.cycleTrackingEnabled}/>}
        {view==='Workout' && <WorkoutSection workouts={data.workouts} today={today} onSave={saveWorkout} onDelete={deleteWorkout}/>}
        {view==='Food' && <FoodSection foodEntries={data.foodEntries} today={today} onSave={saveFoodEntry} onDelete={deleteFoodEntry}/>}
        {view==='Period Tracker' && data.preferences.cycleTrackingEnabled && <PeriodTrackerSection periodEntries={data.periodEntries} today={today} onSave={savePeriodEntry} onDelete={deletePeriodEntry}/>}
        {view==='Year in Pixels' && <YearPixels year={year} today={today} setYear={setYear} moods={data.moods} moodColors={data.preferences.moodColors} setCheckIn={(date:string)=>{setCheckInDate(date);setSelectedMood(data.moods[date]?.mood || 'Happy');setCheckIn(true)}}/>}
        {view==='My Trackers' && <Trackers data={data} setData={setData} today={today} openCreate={()=>setCreateTracker(true)}/>} 
        {view==='Goals & Challenges' && <Goals data={data} setData={setData} today={today} openCreate={()=>setCreateGoal(true)}/>} 
        {view==='Daily Journal' && <Journal data={data} setData={setData} today={today} setToast={setToast}/>}
        {view==='My Achievements' && <Achievements data={data}/>} 
        {view==='Growth Insights' && <Insights data={data} setView={setView}/>}
        {view==='Settings' && <Settings data={data} updatePreferences={updatePreferences} resetData={resetData}/>}
      </div>
    </main>

    {mobileMoreOpen && <button type="button" className="mobile-more-backdrop" aria-label="Close more navigation" onClick={()=>setMobileMoreOpen(false)}/>}
    {mobileMoreOpen && <nav className="mobile-more-menu" aria-label="More pages">{mobileMoreNav.map(([Icon,label])=><button type="button" key={label} className={view===label?'active':''} aria-current={view===label?'page':undefined} onClick={()=>{setView(label);setMobileMoreOpen(false)}}><Icon size={17}/><span>{label}</span></button>)}</nav>}
    <nav className="mobile-nav" style={{ gridTemplateColumns: `repeat(6, minmax(0, 1fr))` }}>{mobileNav.map(([Icon,label])=> <button key={label} className={view===label?'active':''} aria-current={view===label?'page':undefined} onClick={()=>{setView(label);setMobileMoreOpen(false)}}><Icon size={20}/><span>{label.split(' ')[0]}</span></button>)}<button type="button" className={mobileMoreOpen||mobileMoreNav.some(([,label])=>label===view)?'active':''} aria-expanded={mobileMoreOpen} onClick={()=>setMobileMoreOpen(open=>!open)}><MoreHorizontal size={20}/><span>More</span></button></nav>

    <AnimatePresence>{checkIn && <motion.div className="modal-backdrop" initial={{opacity:0}} animate={{opacity:1}} exit={{opacity:0}} onMouseDown={()=>setCheckIn(false)}><motion.div className="modal checkin-modal" initial={{y:30,scale:.96}} animate={{y:0,scale:1}} exit={{y:20,scale:.96}} onMouseDown={e=>e.stopPropagation()}><button className="modal-close" onClick={()=>setCheckIn(false)}><X size={18}/></button><div className="modal-icon"><Sun size={24}/></div><h2>How are you feeling?</h2><p>{checkInDate===today?'Today':checkInDate} · Take a breath and check in with yourself.</p><div className="mood-options">{Object.entries(data.preferences.moodColors).map(([mood,color])=> <button key={mood} className={selectedMood===mood?'selected':''} onClick={()=>setSelectedMood(mood)}><span style={{background:color}}/><strong>{mood}</strong></button>)}</div><button className="primary-button" onClick={saveMood}>Save check-in <Check size={17}/></button></motion.div></motion.div>}</AnimatePresence>

    <AnimatePresence>{createTracker && <CreateTrackerModal close={()=>setCreateTracker(false)} add={(tracker: Tracker)=>{setData(d=>({...d,trackers:[...d.trackers,tracker]}));setCreateTracker(false);setToast('Tracker created')}}/>}</AnimatePresence>
        <AnimatePresence>{createGoal && <CreateGoalModal close={()=>setCreateGoal(false)} existingIds={data.goals.map(goal=>goal.id)} today={today} add={(goal: Goal)=>{setData(d=>({...d,goals:[...d.goals,goal]}));setCreateGoal(false);setToast('Goal created')}}/>}</AnimatePresence>
    <AnimatePresence>{toast && <motion.div className="toast" initial={{y:20,opacity:0}} animate={{y:0,opacity:1}} exit={{y:20,opacity:0}}><Sparkles size={16}/>{toast}</motion.div>}</AnimatePresence>
  </div>
}

function Overview({data,greet,todayLabel,dayOfYear,completion,completedCount,today,todayMood,taskKeys,toggleTask,setView,streak}: any){
 const chart=buildWeeklyTaskActivity(data.tasks,today,taskKeys)
 const previousWeek=buildWeeklyTaskActivity(data.tasks,addLocalDays(today,-7),taskKeys)
 const weeklyCompleted=chart.reduce((sum,day)=>sum+day.completed,0)
 const previousCompleted=previousWeek.reduce((sum,day)=>sum+day.completed,0)
 const hasPreviousRecords=previousWeek.some(day=>day.recorded)
 const weeklyTrend=hasPreviousRecords?`${weeklyCompleted-previousCompleted>=0?'+':''}${weeklyCompleted-previousCompleted} vs last week`:'No previous-week records'
 const goals=(data.goals as Goal[]).filter((goal:Goal)=>(goal.status??'active')==='active').slice(0,2).map((goal:Goal)=>({...goal,...calculateGoalProgress(goal.completed,goal.target)}))
 const taskMeta:any={water:['Drink water',Droplets],move:['Move your body',Footprints],study:['Study session',BookOpen],journal:['Write a journal',Heart]}
 const taskDetail=(id:string)=>{
  if(id==='journal')return data.journals[today]?.text?'Reflection saved':'Private reflection'
  const tracker=data.trackers.find((item:Tracker)=>item.id===id)
  if(!tracker)return 'Daily practice'
  const value=tracker.entries[today]
  return value===undefined?`Target: ${tracker.target}`:`${value} of ${tracker.target} today`
 }
 return <>
  <div className="welcome-row"><div><p className="eyebrow">{todayLabel} · DAY {dayOfYear}</p><h1>{greet}, {data.preferences.name} <span>☀️</span></h1><p>Here's a gentle look at your day.</p></div><div className="streak"><Flame size={20}/><div><strong>{streak} day streak</strong><small>Keep your rhythm</small></div></div></div>
  <div className="metric-grid"><Metric label="Daily completion" value={`${completion}%`} detail={`${completedCount} of ${taskKeys.length} activities`} icon={Check} color="sage"/><Metric label="Bloom points" value={data.points} detail="A little growth counts" icon={Sparkles} color="lavender"/><Metric label="Today's mood" value={todayMood || 'Not checked'} detail="Make a moment for yourself" icon={Sun} color="peach"/></div>
  <div className="dashboard-grid"><section className="card today-card"><div className="card-heading"><div><p className="eyebrow">TODAY</p><h2>Your gentle plan</h2></div><button onClick={()=>setView('My Trackers')}>View all <ChevronRight size={15}/></button></div><div className="task-list">{taskKeys.map((id:string)=>{const [title,Icon]=taskMeta[id];const done=data.tasks[today+'-'+id];return <button key={id} className={`task ${done?'done':''}`} onClick={()=>toggleTask(id)}><span className="task-check">{done?<Check size={16}/>:null}</span><div className="task-icon"><Icon size={17}/></div><div className="task-copy"><strong>{title}</strong><small>{taskDetail(id)}</small></div><MoreHorizontal size={17}/></button>})}</div></section>
  <section className="card week-card"><div className="card-heading"><div><p className="eyebrow">RECORDED TASKS</p><h2>This week</h2></div><span className="trend">{weeklyTrend}</span></div><div className="chart-wrap"><ResponsiveContainer width="100%" height="100%"><AreaChart data={chart}><defs><linearGradient id="activity" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="#829B83" stopOpacity={.28}/><stop offset="95%" stopColor="#829B83" stopOpacity={0}/></linearGradient></defs><CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#eeeae2"/><XAxis dataKey="label" axisLine={false} tickLine={false} tick={{fill:'#9a9a90',fontSize:12}}/><YAxis domain={[0,Math.max(4,...chart.map(day=>day.completed))]} allowDecimals={false} hide/><Tooltip formatter={(value)=>[`${value} completed`,'Tasks']}/><Area type="monotone" dataKey="completed" stroke="#829B83" strokeWidth={3} fill="url(#activity)"/></AreaChart></ResponsiveContainer></div></section>
  <section className="card quote-card"><div className="quote-art">✦</div><p>“The secret of getting ahead is getting started.”</p><span>— Mark Twain</span></section>
  <section className="card goals-card"><div className="card-heading"><div><p className="eyebrow">GOALS</p><h2>In bloom</h2></div><button onClick={()=>setView('Goals & Challenges')}>View all</button></div>{goals.length?goals.map((goal:Goal & {completedCount:number;percentage:number},index:number)=><div className="goal-mini" key={goal.id}><div className="goal-icon" style={{background:index?'#F5E7C6':'#DDE8DC'}}>{index?'📖':'🌿'}</div><div><strong>{goal.title}</strong><div className="progress"><span style={{width:`${goal.percentage}%`}}/></div></div><b>{goal.percentage}%</b></div>):<p className="empty-state">Your saved goals will appear here.</p>}</section></div>
  <WellnessSnapshot data={data} today={today} taskKeys={taskKeys} onNavigate={setView} showPeriodLink={data.preferences.cycleTrackingEnabled}/>
 </>
}

function Metric({label,value,detail,icon:Icon,color}:any){return <div className="metric-card"><div className={`metric-icon ${color}`}><Icon size={20}/></div><div><span>{label}</span><strong>{value}</strong><small>{detail}</small></div></div>}

function YearPixels({year,today,setYear,moods,moodColors,setCheckIn}:any){
 const months=['January','February','March','April','May','June','July','August','September','October','November','December']
 return <><div className="section-heading"><div><p className="eyebrow">YOUR YEAR</p><h1>Year in Pixels</h1><p>Every day is a small part of the whole.</p></div><div className="year-switch"><button onClick={()=>setYear(year-1)}><ChevronLeft size={18}/></button><strong>{year}</strong><button onClick={()=>setYear(year+1)}><ChevronRight size={18}/></button></div></div><div className="pixels-layout"><div className="pixels-card card">{months.map((month,m)=>{const count=daysInMonth(year,m);return <div className="month-grid" key={month}><h3>{month.slice(0,3)}</h3><div className="month-squares">{Array.from({length:count},(_,i)=>{const key=`${year}-${String(m+1).padStart(2,'0')}-${String(i+1).padStart(2,'0')}`;const mood=moods[key]?.mood;return <button key={key} title={`${month} ${i+1}: ${mood||'Unrecorded'}`} className="pixel" style={{background:mood?moodColors[mood]:isFutureDateInCurrentMonth(key,today)?'#F1F0EA':'#ECEBE5'}} onClick={()=>setCheckIn(key)}><span>{i+1}</span></button>})}</div></div>})}</div><aside className="pixels-side"><div className="card legend-card"><h3>Mood palette</h3>{Object.entries(moodColors).map(([m,c])=><div className="legend-row" key={m}><span style={{background:c as string}}/><strong>{m}</strong><small>{Object.values(moods).filter((x:any)=>x.mood===m).length} days</small></div>)}</div><div className="card insight-card"><Sparkles size={18}/><div><strong>{Object.keys(moods).length?`${Object.keys(moods).length} recorded days`:'No records yet'}</strong><p>{Object.keys(moods).length?'Your pixels reflect the emotions you actually recorded.':'Start a check-in to begin your emotional year.'}</p></div></div></aside></div></>
}

function Trackers({data,setData,today,openCreate}:any){
 const [editing,setEditing]=useState<Tracker|null>(null)
 const update=(id:string,value:number)=>setData((d:AppData)=>({...d,trackers:d.trackers.map(t=>t.id===id?{...t,entries:{...t.entries,[today]:value}}:t)}))
 const remove=(id:string)=>setData((d:AppData)=>({...d,trackers:d.trackers.filter(t=>t.id!==id)}))
 const iconFor=(name:string)=>name==='sleep'?Moon:name==='move'?Footprints:name==='water'?Droplets:Heart
 return <><div className="section-heading"><div><p className="eyebrow">DAILY TRACKING</p><h1>My Trackers</h1><p>Notice the small patterns that shape your life.</p></div><button className="primary-button" onClick={openCreate}><Plus size={17}/> Create tracker</button></div>{data.trackers.length===0?<section className="card tracker-empty-state"><span className="tracker-icon"><Heart size={22}/></span><h2>No trackers yet</h2><p>Create a tracker for a small daily practice. You can update it whenever it suits you.</p><button className="primary-button" onClick={openCreate}><Plus size={17}/> Create your first tracker</button></section>:<div className="tracker-grid">{data.trackers.map((t:Tracker)=>{const Icon=iconFor(t.icon);const value=t.entries[today]||0;const pct=Math.min(100,Math.round(value/t.target*100));return <div className="tracker-card card" key={t.id}><div className="tracker-top"><div className="tracker-icon" style={{background:t.color+'22',color:t.color}}><Icon size={21}/></div><div className="card-actions"><button onClick={()=>setEditing(t)} aria-label={`Edit ${t.name}`}><SlidersHorizontal size={15}/></button><button onClick={()=>remove(t.id)} aria-label="Delete tracker"><Trash2 size={15}/></button></div></div><p className="eyebrow">{t.category}</p><h2>{t.name}</h2><div className="tracker-value"><strong>{value}</strong><span>/ {t.target}</span></div><div className="progress"><span style={{width:pct+'%',background:t.color}}/></div><div className="stepper"><button onClick={()=>update(t.id,Math.max(0,value-1))}>−</button><span>{pct}% today</span><button onClick={()=>update(t.id,value+1)}>+</button></div></div>})}</div>}{editing&&<CreateTrackerModal close={()=>setEditing(null)} initial={editing} add={(updated:Tracker)=>{setData((d:AppData)=>({...d,trackers:d.trackers.map(t=>t.id===updated.id?updated:t)}));setEditing(null)}}/>}</>
}

function Goals({data,setData,today,openCreate}:any){
 const [editing,setEditing]=useState<Goal|null>(null)
 const [filter,setFilter]=useState<'All'|'Active'|'Completed'|'Needs SMART Review'|'Archived'>('All')
 const toggle=(goalId:string,date=today)=>setData((d:AppData)=>{const goal=d.goals.find(g=>g.id===goalId);if(!goal||(goal.status??'active')!=='active')return d;const completed=!goal.completed[date];const pointsKey=`goal-${goalId}-${date}-awarded`;const already=d.tasks[pointsKey];return {...d,goals:d.goals.map(g=>g.id===goalId?{...g,completed:{...g.completed,[date]:completed}}:g),tasks:{...d.tasks,[pointsKey]:completed||already},points:completed&&!already?d.points+5:d.points}})
 const updateStatus=(id:string,status:GoalStatus)=>setData((d:AppData)=>({...d,goals:d.goals.map(goal=>goal.id===id?{...goal,status}:goal)}))
 const remove=(goal:Goal)=>{if(!window.confirm(`Permanently delete "${goal.title}" and its saved completion dates?`))return;setData((d:AppData)=>({...d,goals:d.goals.filter(item=>item.id!==goal.id)}))}
 const filters=['All','Active','Completed','Needs SMART Review','Archived'] as const
 const goalDetails=(data.goals as Goal[]).map((goal:Goal)=>({goal,progress:calculateGoalProgress(goal.completed,goal.target),smart:calculateSMARTScore(goal.criteria,goal.end),status:goal.status??'active'}))
 const visibleGoals=goalDetails.filter(({smart,status})=>{
  if(filter==='All')return true
  if(filter==='Needs SMART Review')return status!=='archived'&&smart.score<100
  return status===filter.toLowerCase()
 })
 const goalDates=recentLocalDates(today,14)
 return <>
  <div className="section-heading"><div><p className="eyebrow">GROW WITH INTENTION</p><h1>GoalCraft</h1><p>Shape a clear goal, then track the days you show up.</p></div><button className="primary-button" onClick={openCreate}><Plus size={17}/> Create SMART goal</button></div>
  <div className="goal-filters" role="group" aria-label="Filter goals">{filters.map(option=><button type="button" key={option} className={filter===option?'selected':''} aria-pressed={filter===option} onClick={()=>setFilter(option)}>{option}</button>)}</div>
  {visibleGoals.length===0?<section className="card goal-empty-state"><span className="goal-badge"><Target size={20}/></span><h2>{data.goals.length===0?'Create your first SMART goal':'No goals in this filter'}</h2><p>{data.goals.length===0?'Use GoalCraft to define what matters, how you will measure it, and when you want to finish.':'Try another filter or create a new goal.'}</p>{data.goals.length===0&&<button className="primary-button" onClick={openCreate}><Plus size={17}/> Create SMART goal</button>}</section>:<div className="goal-grid">{visibleGoals.map(({goal,progress,smart,status})=><article className="goal-card card" key={goal.id}>
   <div className="goal-card-top"><div className="goal-badge"><Target size={20}/></div><div className="goal-card-actions"><button type="button" onClick={()=>setEditing(goal)} aria-label={`Edit ${goal.title}`} title="Edit goal"><SlidersHorizontal size={15}/></button><button type="button" onClick={()=>updateStatus(goal.id,status==='archived'?'active':'archived')} aria-label={status==='archived'?`Restore ${goal.title}`:`Archive ${goal.title}`} title={status==='archived'?'Restore goal':'Archive goal'}>{status==='archived'?<RotateCcw size={15}/>:<Archive size={15}/>}</button><button type="button" onClick={()=>remove(goal)} aria-label={`Delete ${goal.title}`} title="Delete goal"><Trash2 size={15}/></button></div></div>
   <div className="goal-title-row"><div><p className="eyebrow">{goal.category}</p><h2>{goal.title}</h2></div><span className={`goal-status ${status}`}>{status}</span></div>
   {goal.description&&<p className="goal-description">{goal.description}</p>}
   <div className="goal-meta-row"><span>Deadline</span><strong>{goal.end?formatLocalDate(goal.end):'Not set'}</strong></div>
   <div className="goal-smart-score"><span>SMART score</span><strong>{smart.score}<small>/100</small></strong></div>
   {smart.score<100&&<p className="goal-review-note">Needs SMART review · {smart.missing.map(item=>item.label).join(', ')}</p>}
   <div className="goal-progress-copy"><span>{progress.completedCount} of {goal.target} saved completion days</span><strong>{progress.percentage}%</strong></div>
   <div className="progress"><span style={{width:`${progress.percentage}%`}}/></div>
  <div className="challenge-dates">{goalDates.slice(0,Math.min(Math.max(goal.target,0),14)).map((date:string)=><button type="button" key={date} title={date} disabled={status!=='active'} className={goal.completed[date]?'goal-day done':'goal-day'} onClick={()=>toggle(goal.id,date)}>{goal.completed[date]?<Check size={12}/>:Number(date.slice(-2))}</button>)}</div>
  <div className="goal-footer"><button disabled={status!=='active'} className={goal.completed[today]?'goal-done':'goal-open'} onClick={()=>toggle(goal.id,today)}>{goal.completed[today]?<><Check size={16}/> Today complete</>:<><Plus size={16}/> Mark today done</>}</button><button className="goal-complete-action" type="button" disabled={status==='archived'} onClick={()=>updateStatus(goal.id,status==='completed'?'active':'completed')}>{status==='completed'?'Reopen goal':'Complete goal'}</button></div>
  </article>)}</div>}
  {editing&&<CreateGoalModal close={()=>setEditing(null)} initial={editing} existingIds={data.goals.map((goal:Goal)=>goal.id)} today={today} add={(updated:Goal)=>{setData((d:AppData)=>({...d,goals:d.goals.map(g=>g.id===updated.id?updated:g)}));setEditing(null)}}/>}
 </>
}

function Journal({data,setData,today,setToast}:any){
 const [query,setQuery]=useState('')
 const [selectedDate,setSelectedDate]=useState(today)
 const [draftsByDate,setDraftsByDate]=useState<Record<string,JournalEntry>>({})
 const draft=draftsByDate[selectedDate]||null
 const setDraft=(value:JournalEntry|null)=>{
   setDraftsByDate(current=>{
     if(value)return {...current,[selectedDate]:value}
     const next={...current}
     delete next[selectedDate]
     return next
   })
 }
 const entry=draft || data.journals[selectedDate] || { id:'', text:'', gratitude:'', highlight:'', createdAt:'', updatedAt:'' }
 const update=(field:keyof JournalEntry,value:string)=>{
   const now=new Date().toISOString()
   const next={...entry,[field]:value,id:entry.id || `journal-${crypto.randomUUID?.() || Date.now()}`,createdAt:entry.createdAt || now,updatedAt:now}
   setDraft(next)
 }
 const save=()=>{
   if (!entry.text.trim() && !entry.gratitude.trim() && !entry.highlight.trim()) return
   setData((d:AppData)=>{
     const now=new Date().toISOString()
     const key=selectedDate+'-journal-awarded'
     const already=d.tasks[key]
     const saved={...entry,id:entry.id || `journal-${crypto.randomUUID?.() || Date.now()}`,createdAt:entry.createdAt || now,updatedAt:now}
     return {...d,journals:{...d.journals,[selectedDate]:saved},tasks:{...d.tasks,[selectedDate+'-journal']:true,[key]:true},points:already?d.points:d.points+5}
   })
   setDraftsByDate(current=>{const next={...current};delete next[selectedDate];return next})
   setToast('Journal entry saved')
 }
 const remove=()=>{
   if (!data.journals[selectedDate]) return
   if (!window.confirm('Delete this journal entry? This cannot be undone.')) return
   setData((d:AppData)=>{const journals={...d.journals};delete journals[selectedDate];return {...d,journals}})
  setDraftsByDate(current=>{const next={...current};delete next[selectedDate];return next})
   setSelectedDate(today)
   setToast('Journal entry deleted')
 }
 const dates=Object.keys(data.journals).filter(k=>JSON.stringify(data.journals[k]).toLowerCase().includes(query.toLowerCase())).sort((a,b)=>b.localeCompare(a))
 const createNew=()=>{
   if(data.journals[today]){
     setSelectedDate(today)
     setToast("Today's saved entry is open. Edit it to make changes.")
     return
   }
   setDraft({id:'',text:'',gratitude:'',highlight:'',createdAt:'',updatedAt:''})
   setSelectedDate(today)
 }
 return <><div className="section-heading"><div><p className="eyebrow">PRIVATE & PERSONAL</p><h1>Daily Journal</h1><p>{formatLocalDate(selectedDate)}</p></div><div className="journal-actions">{data.journals[selectedDate]&&<button className="secondary-button" onClick={remove}><Trash2 size={15}/> Delete</button>}<button className="secondary-button" onClick={createNew}><Plus size={15}/> New entry</button><button className="primary-button" disabled={!entry.text.trim()&&!entry.gratitude.trim()&&!entry.highlight.trim()} onClick={save}><Check size={17}/> Save entry</button></div></div><div className="journal-layout"><section className="card journal-editor"><div className="journal-label"><Lock size={14}/> Private entry</div><textarea aria-label="Journal text" value={entry.text||''} onChange={e=>update('text',e.target.value)} placeholder="Write freely... What is on your mind today?"/><div className="guided"><label><span>I'm grateful for</span><input aria-label="Gratitude" value={entry.gratitude||''} onChange={e=>update('gratitude',e.target.value)} placeholder="Three small things..."/></label><label><span>Today's highlight</span><input aria-label="Highlight" value={entry.highlight||''} onChange={e=>update('highlight',e.target.value)} placeholder="A moment worth remembering..."/></label></div></section><aside className="journal-aside"><div className="card prompt-card"><Sparkles size={18}/><p className="eyebrow">A GENTLE PROMPT</p><h3>What made you feel most yourself today?</h3><button onClick={()=>update('text',(entry.text?'':'')+'What made me feel most myself today was ')}>Use prompt</button></div><div className="card past-card"><div className="past-heading"><h3>Saved reflections</h3><Search size={14}/></div><input className="journal-search" aria-label="Search journal" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search entries"/> {dates.length?dates.map(k=><button key={k} onClick={()=>{setDraft(null);setSelectedDate(k)}}><CalendarDays size={15}/><span>{formatLocalDate(k)}<small>{data.journals[k]?.text?.slice(0,28)||data.journals[k]?.highlight?.slice(0,28)||'A quiet entry'}...</small></span></button>):<div className="empty-state">No journal entries yet. Write one above.</div>}</div></aside></div></>
}

function Achievements({data}:any){
 const icons=['🌱','🌿','🌳','🌸','🔥','📔','💜','🤝']
 const codes=Object.keys(achievementDefinitions)
 return <><div className="section-heading"><div><p className="eyebrow">YOUR LITTLE WINS</p><h1>Achievements</h1><p>Growth deserves to be celebrated.</p></div><div className="points-big"><Sparkles size={18}/><strong>{data.points}</strong><span>Bloom Points</span></div></div><div className="badge-grid">{codes.map((code,index)=>{const item=achievementDefinitions[code as keyof typeof achievementDefinitions];const unlock=data.achievements?.[code];return <motion.div whileHover={{y:-4}} className={`badge-card card ${unlock?'earned':'locked'}`} key={code}><div className="badge-emoji">{icons[index]}</div><h3>{item.title}</h3><p>{item.description}</p>{unlock?<span className="earned-label"><Check size={13}/> Earned {new Date(unlock.earnedAt).toLocaleDateString()}</span>:<span className="locked-label"><Lock size={13}/> Keep growing</span>}</motion.div>})}</div></>
}

function Insights({data,setView}:{data:AppData;setView:(view:View)=>void}){
 const moodEntries=Object.values(data.moods) as MoodEntry[]
 const moodNames=['Amazing','Happy','Neutral','Sad','Stressed']
 const pie=moodNames.map(name=>({name,value:moodEntries.filter(m=>m.mood===name).length,color:data.preferences.moodColors[name]})).filter(item=>item.value>0)
 const total=moodEntries.length||1
 const dominant=[...pie].sort((first,second)=>second.value-first.value)[0]
 const goalCount=data.goals.reduce((sum:number,goal:Goal)=>sum+Object.values(goal.completed).filter(Boolean).length,0)
 const trackerCount=data.trackers.reduce((sum:number,tracker:Tracker)=>sum+Object.keys(tracker.entries).length,0)
 const journalCount=Object.values(data.journals).filter(entry=>entry.text.trim()||entry.gratitude.trim()||entry.highlight.trim()).length
 const recordCounts=[
  {label:'Mood check-ins',value:moodEntries.length},
  {label:'Journal entries',value:journalCount},
  {label:'Tracker entries',value:trackerCount},
  {label:'Goal check-ins',value:goalCount},
 ]
 const pieData=pie.length?pie:[{name:'No records',value:1,color:'#E8E5DD'}]
 const reflection=`${moodEntries.length} mood check-ins, ${journalCount} journal entries, ${trackerCount} tracker entries, and ${goalCount} goal completions are saved.`
 return <><div className="section-heading"><div><p className="eyebrow">PATTERNS IN YOUR RECORDS</p><h1>Growth Insights</h1><p>Recorded activity only; no assessment scores are inferred.</p></div></div><div className="insights-grid"><section className="card mood-insight"><div className="card-heading"><div><p className="eyebrow">MOOD CHECK-INS</p><h2>Your recorded moods</h2></div></div><div className="pie-wrap"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={pieData} innerRadius={58} outerRadius={82} dataKey="value" paddingAngle={3}>{pieData.map(item=><Cell key={item.name} fill={item.color}/>)}</Pie></PieChart></ResponsiveContainer><div className="pie-center"><strong>{dominant?Math.round(dominant.value/total*100)+'%':'—'}</strong><span>{dominant?.name||'No data'}</span></div></div><div className="pie-legend">{pie.map(item=><span key={item.name}><i style={{background:item.color}}/> {item.name} <b>{Math.round(item.value/total*100)}%</b></span>)}</div></section><section className="card radar-card"><div className="card-heading"><div><p className="eyebrow">SELF-ASSESSMENT</p><h2>Temperament profile</h2></div></div><div className="empty-state"><p>No self-assessment is recorded. Complete an assessment before temperament dimensions can be displayed. Assessment results are not available in this version.</p></div></section><section className="card insight-summary"><Sparkles size={20}/><p className="eyebrow">SAVED ACTIVITY</p><h2>{dominant?`${dominant.name} is your most recorded mood.`:'Your activity will appear here as you add records.'}</h2><p>{reflection}</p><div className="record-count-list">{recordCounts.map(record=><p key={record.label}><span>{record.label}</span><strong>{record.value}</strong></p>)}</div><button onClick={()=>setView('My Trackers')}>View trackers <ChevronRight size={15}/></button></section> </div></>
}

 function Settings({
  data,
  updatePreferences,
  resetData,
 }: {
  data: AppData
  updatePreferences: (patch: Partial<Preferences>, persistImmediately?: boolean) => void
  resetData: () => void
 }){
  const updatePrefs=(patch:Partial<Preferences>)=>updatePreferences(patch)
  const setMoodColor=(mood:string,color:string)=>updatePreferences({moodColors:{...data.preferences.moodColors,[mood]:color}})
 const themes=['Midnight','Ivory','Lavender'] as const
 return <><div className="section-heading"><div><p className="eyebrow">MAKE IT YOURS</p><h1>Settings</h1><p>Shape DAYFOLIO to feel like you.</p></div></div><div className="settings-layout">
 <section className="card settings-card"><h2>Profile</h2>
  <div className="setting-row"><div><strong>Display name</strong><small>How you appear in DAYFOLIO</small></div><input aria-label="Profile name" value={data.preferences.name} onChange={e=>updatePrefs({name:e.target.value})}/></div>
  <div className="setting-row"><div><strong>Gender</strong><small>Optional profile detail</small></div><select aria-label="Gender" value={data.preferences.gender} onChange={e=>updatePreferences({gender:e.target.value as Gender}, true)}><option>Female</option><option>Male</option><option>Prefer not to say</option><option>Other</option></select></div>
  <div className="setting-row"><div><strong>Menstrual cycle tracking</strong><small>Optional and independent of gender. Turning it off hides the tracker without deleting records.</small></div><label className="wellness-toggle"><input type="checkbox" checked={data.preferences.cycleTrackingEnabled} onChange={e=>updatePreferences({cycleTrackingEnabled:e.target.checked}, true)}/><span>Enable</span></label></div>
  <div className="setting-row"><div><strong>Private data</strong><small>Your data is synced to your account</small></div><Lock size={18}/></div>
 </section>
 <section className="card settings-card"><h2>Appearance</h2><div className="setting-row theme-row"><div><strong>Theme</strong><small>{data.preferences.theme}</small></div><div className="theme-options">{themes.map(theme=><button key={theme} aria-label={`${theme} theme`} className={data.preferences.theme===theme?'selected':''} onClick={()=>updatePrefs({theme})}>{theme}</button>)}</div></div><div className="setting-row"><div><strong>Accent colour</strong><small>Used throughout the interface</small></div><input aria-label="Accent colour" type="color" value={data.preferences.accent} onChange={e=>updatePrefs({accent:e.target.value})}/></div><div className="setting-row mood-colors"><div><strong>Mood colours</strong><small>Personalise your year in pixels</small></div><div>{Object.entries(data.preferences.moodColors).map(([mood,color])=><label key={mood}>{mood}<input aria-label={`${mood} mood colour`} type="color" value={color as string} onChange={e=>setMoodColor(mood,e.target.value)}/></label>)}</div></div></section>
 <section className="card settings-card danger"><h2>Data</h2><div className="setting-row"><div><strong>Reset demo data</strong><small>Restore the original sample experience</small></div><button onClick={resetData}><RotateCcw size={15}/> Reset</button></div></section></div></>
}

function CreateTrackerModal({close,add,initial}:any){const [name,setName]=useState(initial?.name||'');const [category,setCategory]=useState(initial?.category||'Lifestyle');const [color,setColor]=useState(initial?.color||'#829B83');const [target,setTarget]=useState(initial?.target||1);return <motion.div className="modal-backdrop" initial={{opacity:0}} animate={{opacity:1}} exit={{opacity:0}} onMouseDown={close}><motion.div className="modal form-modal" initial={{y:30}} animate={{y:0}} exit={{y:20}} onMouseDown={e=>e.stopPropagation()}><button className="modal-close" onClick={close}><X size={18}/></button><p className="eyebrow">{initial?'EDIT TRACKER':'NEW TRACKER'}</p><h2>{initial?'Update this tracker':'What would you like to notice?'}</h2><label>Tracker name<input value={name} onChange={e=>setName(e.target.value)} placeholder="e.g. Meditation"/></label><label>Category<select value={category} onChange={e=>setCategory(e.target.value)}><option>Lifestyle</option><option>Health</option><option>Learning</option><option>Food</option></select></label><label>Daily target<input type="number" min="1" value={target} onChange={e=>setTarget(Math.max(1,Number(e.target.value)||1))}/></label><label>Colour<div className="color-row">{['#829B83','#B9A5CC','#E8B9A7','#77A6B6','#F0DFA5'].map(c=><button key={c} type="button" style={{background:c}} className={color===c?'chosen':''} onClick={()=>setColor(c)}/>)}</div></label><button className="primary-button" disabled={!name.trim()} onClick={()=>add({id:initial?.id||'tracker-'+Date.now(),name:name.trim(),category,color,icon:initial?.icon||'heart',target,entries:initial?.entries||{}})}>{initial?'Save changes':'Create tracker'}</button></motion.div></motion.div>}

const goalCategories=['Educational','Professional','Personal'] as const
const smartQuestions:[keyof SMARTCriteria,string,string][]=[
 ['specific','What exactly will you do?','Example: I will read one book about project leadership.'],
 ['measurable','How will you measure success?','Example: I will finish 12 books and record each completed title.'],
 ['achievable','Why is this realistic for you?','Example: I can set aside 20 minutes during my lunch break.'],
 ['relevant','Why does this goal matter to you?','Example: Building this skill supports the role I want next.'],
]

function uniqueGoalId(existingIds:string[]):string{
 let id=`goal-${globalThis.crypto?.randomUUID?.()??`${Date.now()}-${Math.random().toString(36).slice(2,9)}`}`
 while(existingIds.includes(id))id=`goal-${Date.now()}-${Math.random().toString(36).slice(2,9)}`
 return id
}

function CreateGoalModal({close,add,initial,existingIds,today}:{close:()=>void;add:(goal:Goal)=>void;initial?:Goal;existingIds:string[];today:string}){
 const [step,setStep]=useState<1|2|3>(1)
 const [title,setTitle]=useState(initial?.title??'')
 const [description,setDescription]=useState(initial?.description??'')
 const [category,setCategory]=useState(initial?.category??'Personal')
 const [target,setTarget]=useState(initial?.target??30)
 const [deadline,setDeadline]=useState(initial?.end??'')
 const [criteria,setCriteria]=useState<SMARTCriteria>(()=>({
  specific:initial?.criteria?.specific??'',
  measurable:initial?.criteria?.measurable??'',
  achievable:initial?.criteria?.achievable??'',
  relevant:initial?.criteria?.relevant??'',
  timeBound:initial?.criteria?.timeBound??'',
 }))
 const score=calculateSMARTScore(criteria,deadline)
 const coachSuggestions=buildGoalCoachSuggestions(title,criteria,deadline,description)
 const canSave=Boolean(title.trim())&&Number.isInteger(target)&&target>=1&&(Boolean(initial)||Boolean(deadline))
 const existingCategoryIsLegacy=Boolean(initial?.category&&!goalCategories.includes(initial.category as typeof goalCategories[number]))
 const deadlineRequired=!initial
 const canContinue=Boolean(title.trim())&&Number.isInteger(target)&&target>0&&(!deadlineRequired||Boolean(deadline))
 const changeDeadline=(value:string)=>{setDeadline(value);setCriteria(current=>({...current,timeBound:value}))}
 const saveGoal=()=>{
  if(!title.trim()||!Number.isInteger(target)||target<1||(!initial&&!deadline))return
  const savedCriteria={...criteria,timeBound:deadline||criteria.timeBound}
  const savedScore=calculateSMARTScore(savedCriteria,deadline)
  add({
   ...(initial??{}),
   id:initial?.id??uniqueGoalId(existingIds),
   title:title.trim(),
   description:description.trim(),
   category,
   target,
   end:deadline,
   points:initial?.points??target*3,
   completed:initial?.completed??{},
   criteria:savedCriteria,
   needsSMARTReview:savedScore.score<100,
   status:initial?.status??'active',
  })
 }
 const stepTitle=step===1?'Goal details':step===2?'SMART framework':'Review your goal'
 return <motion.div className="modal-backdrop" initial={{opacity:0}} animate={{opacity:1}} exit={{opacity:0}} onMouseDown={close}>
  <motion.div className="modal form-modal goalcraft-modal" initial={{y:24,opacity:0}} animate={{y:0,opacity:1}} exit={{y:16,opacity:0}} onMouseDown={event=>event.stopPropagation()}>
   <button className="modal-close" aria-label="Close GoalCraft" onClick={close}><X size={18}/></button>
   <p className="eyebrow">{initial?'EDIT GOAL':'GOALCRAFT · STEP '+step+' OF 3'}</p>
   <div className="goalcraft-step-indicator" aria-label={`Step ${step} of 3`}>{[1,2,3].map(item=><span key={item} className={item<=step?'active':''}/>)}</div>
   <h2>{stepTitle}</h2>
   {step===1&&<div className="goalcraft-fields">
    <label>Goal title<input autoFocus value={title} onChange={event=>setTitle(event.target.value)} placeholder="e.g. Complete a beginner Spanish course"/></label>
    <label>Description <span className="optional-label">Optional</span><textarea rows={2} value={description} onChange={event=>setDescription(event.target.value)} placeholder="Add context that will help you stay focused."/></label>
    <label>Category<select value={category} onChange={event=>setCategory(event.target.value)}>{goalCategories.map(option=><option key={option} value={option}>{option}</option>)}{existingCategoryIsLegacy&&<option value={initial?.category}>{initial?.category} · existing</option>}</select></label>
    <label>Target completion date<input type="date" min={initial?undefined:today} value={deadline} onChange={event=>changeDeadline(event.target.value)}/><small className="goalcraft-help">Your selected deadline is also used for the Time-bound SMART criterion.</small></label>
    <label>Tracking target<select value={target} onChange={event=>setTarget(Number(event.target.value))}>{initial&&![7,15,30,60,90].includes(initial.target)&&<option value={initial.target}>{initial.target} completed days · existing</option>}<option value={7}>7 completed days</option><option value={15}>15 completed days</option><option value={30}>30 completed days</option><option value={60}>60 completed days</option><option value={90}>90 completed days</option></select><small className="goalcraft-help">Progress continues to count saved completion dates only.</small></label>
   </div>}
   {step===2&&<div className="goalcraft-fields">
    {smartQuestions.map(([key,label,example])=><label key={key}>{label}<textarea rows={2} value={criteria[key]} onChange={event=>setCriteria(current=>({...current,[key]:event.target.value}))} placeholder={example}/><small className="goalcraft-help">{example}</small></label>)}
    <label>Time-bound · choose your deadline<input type="date" min={initial?undefined:today} value={deadline} onChange={event=>changeDeadline(event.target.value)}/><small className="goalcraft-help">A date selected by you earns the Time-bound points.</small></label>
   </div>}
   {step===3&&<div className="goalcraft-review">
    <div className="goalcraft-review-heading"><div><p className="eyebrow">SMART SCORE</p><strong>{score.score}<small>/100</small></strong></div><span className={score.score===100?'goal-status completed':'goal-status active'}>{score.score===100?'Complete':'Needs review'}</span></div>
    <p className="goalcraft-score-explanation">Each criterion is worth 20 points. Text criteria receive points when the answer has at least 3 words and 20 characters; Time-bound receives points when you choose a valid date. This is a completeness check, not an AI quality judgment.</p>
    <div className="goalcraft-summary"><p><span>Goal</span><strong>{title.trim()||'Untitled goal'}</strong></p><p><span>Description</span><strong>{description.trim()||'Not provided'}</strong></p><p><span>Category</span><strong>{category}</strong></p><p><span>Deadline</span><strong>{deadline||'Not set'}</strong></p><p><span>Tracking target</span><strong>{target} completed days</strong></p></div>
    <div className="goalcraft-criteria-list">{score.criteria.map(item=><div key={item.key}><span className={item.complete?'complete':''}>{item.complete?<Check size={14}/>:<span/>}</span><strong>{item.label}</strong><b>{item.complete?'20':'0'}/20</b></div>)}</div>
    {score.missing.length>0&&<p className="goalcraft-review-note">Still to define: {score.missing.map(item=>item.label).join(', ')}. You can save now and revisit the missing criteria later.</p>}
    {!initial&&!deadline&&<p className="goalcraft-review-note">Choose a target completion date before saving this new goal.</p>}
    <section className="goalcraft-coach"><p className="eyebrow">GOAL COACH · RULE-BASED SUGGESTIONS</p><ul>{coachSuggestions.map(suggestion=><li key={suggestion}>{suggestion}</li>)}</ul></section>
   </div>}
   <div className="goalcraft-actions">
    {step>1&&<button type="button" className="secondary-button" onClick={()=>setStep(current=>(current-1) as 1|2|3)}>Back</button>}
    {step<3?<button type="button" className="primary-button" disabled={step===1&&!canContinue} onClick={()=>setStep(current=>(current+1) as 1|2|3)}>Continue <ChevronRight size={16}/></button>:<button type="button" className="primary-button" disabled={!canSave} onClick={saveGoal}>{initial?'Save changes':'Save goal'} <Check size={16}/></button>}
   </div>
  </motion.div>
 </motion.div>
}

export default App
