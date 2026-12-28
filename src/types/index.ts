export type EntityId = string
export type ISODateTime = string
export type LocalDate = string
export type RecordOrigin = 'demo' | 'user' | 'migrated'
export type DataOrigin = RecordOrigin | 'empty'
export type AppView =
  | 'Overview'
  | 'Year in Pixels'
  | 'My Trackers'
  | 'Goals & Challenges'
  | 'Daily Journal'
  | 'My Achievements'
  | 'Growth Insights'
  | 'Settings'

export type ThemeName = 'Ivory' | 'Sage' | 'Lavender' | 'Midnight'
export type TemperamentType = 'Fear' | 'Rage' | 'Courage' | 'Peace'

export interface UserPreferences {
  theme: ThemeName
  accent: string
  moodColors: Record<string, string>
  [key: string]: unknown
}

export interface UserProfile {
  id: EntityId
  name: string
  points: number
  preferences: UserPreferences
  createdAt: ISODateTime
  updatedAt: ISODateTime
}

export interface BaselineAssessment {
  id: EntityId
  profileId: EntityId
  completedAt: ISODateTime
  createdAt: ISODateTime
  scores: Partial<Record<TemperamentType, number>>
  answers: Record<string, string | number | boolean>
}

export interface SMARTCriteria {
  specific: string
  measurable: string
  achievable: string
  relevant: string
  timeBound: string
}

export interface LegacyGoalRecord {
  id?: string
  title?: string
  category?: string
  target?: number
  end?: string
  points?: number
  completed?: Record<string, boolean>
  [key: string]: unknown
}

export interface SMARTGoal {
  id: EntityId
  profileId: EntityId
  title: string
  description: string
  category: string
  criteria: SMARTCriteria
  needsSMARTReview: boolean
  startDate: LocalDate | null
  endDate: LocalDate | null
  status: 'active' | 'completed' | 'paused' | 'archived'
  milestoneIds: EntityId[]
  createdAt: ISODateTime
  updatedAt: ISODateTime
  legacy?: LegacyGoalRecord
}

export interface GoalMilestone {
  id: EntityId
  goalId: EntityId
  title: string
  dueDate: LocalDate | null
  completedAt: ISODateTime | null
  createdAt: ISODateTime
  updatedAt: ISODateTime
}

export interface TemperamentAssessment {
  id: EntityId
  profileId: EntityId
  completedAt: ISODateTime
  createdAt: ISODateTime
  answers: Record<string, string | number>
  scores: Record<TemperamentType, number>
  primaryTemperament: TemperamentType
}

export interface DailyEmotionalCheckIn {
  id: EntityId
  profileId: EntityId
  date: LocalDate
  emotion: string
  intensity: number | null
  notes: string
  createdAt: ISODateTime
  updatedAt: ISODateTime
}

export interface Resolution {
  id: EntityId
  profileId: EntityId
  goalId: EntityId | null
  title: string
  description: string
  commitmentDays: 30 | 60 | 90
  startDate: LocalDate
  endDate: LocalDate
  status: 'active' | 'completed' | 'paused' | 'abandoned'
  createdAt: ISODateTime
  updatedAt: ISODateTime
}

export interface ResolutionDailyLog {
  id: EntityId
  resolutionId: EntityId
  date: LocalDate
  completed: boolean
  note: string
  createdAt: ISODateTime
  updatedAt: ISODateTime
}

export interface GrowthAssessment {
  id: EntityId
  profileId: EntityId
  baselineAssessmentId: EntityId | null
  assessedAt: ISODateTime
  periodStart: LocalDate
  periodEnd: LocalDate
  metrics: Record<string, number>
  createdAt: ISODateTime
}

export interface Achievement {
  id: EntityId
  profileId: EntityId
  code: string
  title: string
  description: string
  earnedAt: ISODateTime
  evidence: Record<string, string | number | boolean>
}

export interface JournalEntry {
  id: EntityId
  profileId: EntityId
  date: LocalDate
  text: string
  gratitude: string
  highlight: string
  createdAt: ISODateTime
  updatedAt: ISODateTime
}

export interface Tracker {
  id: EntityId
  profileId: EntityId
  name: string
  category: string
  color: string
  icon: string
  target: number
  entries: Record<LocalDate, number>
  createdAt: ISODateTime
  updatedAt: ISODateTime
  legacy?: Record<string, unknown>
}

export interface LegacyMoodRecord {
  date: LocalDate
  mood: string
  note: string
}

export interface LegacyDayfolioData {
  points?: number
  preferences?: Record<string, unknown>
  trackers?: Array<Record<string, unknown>>
  goals?: LegacyGoalRecord[]
  moods?: Record<string, { mood?: string; note?: string; [key: string]: unknown }>
  journals?: Record<string, { text?: string; gratitude?: string; highlight?: string; [key: string]: unknown }>
  tasks?: Record<string, boolean>
  achievements?: Array<Record<string, unknown>>
  [key: string]: unknown
}

export interface LegacyDayfolioRecords {
  rawData: LegacyDayfolioData | null
  moodRecords: LegacyMoodRecord[]
  taskRecords: Record<string, boolean>
  achievementEvidence: {
    points: number
    tasks: Record<string, boolean>
  }
  corruptedInnerQuestData: string | null
}

export interface MigrationMetadata {
  completed: boolean
  status: 'fresh' | 'migrated' | 'already-current' | 'legacy-corrupt' | 'storage-unavailable' | 'unsupported-version'
  sourceKey: string | null
  migratedAt: ISODateTime | null
}

export interface InnerQuestStorageEnvelope {
  schemaVersion: 1
  profile: UserProfile
  baselineAssessments: BaselineAssessment[]
  goals: SMARTGoal[]
  goalMilestones: GoalMilestone[]
  temperamentAssessments: TemperamentAssessment[]
  dailyCheckIns: DailyEmotionalCheckIn[]
  resolutions: Resolution[]
  resolutionDailyLogs: ResolutionDailyLog[]
  growthAssessments: GrowthAssessment[]
  achievements: Achievement[]
  journalEntries: JournalEntry[]
  trackers: Tracker[]
  tasks: Record<string, boolean>
  legacy: LegacyDayfolioRecords
  migration: MigrationMetadata
  dataOrigin?: DataOrigin
  recordOrigins?: Record<string, RecordOrigin>
}

export type DataUpdater = (
  current: InnerQuestStorageEnvelope,
) => InnerQuestStorageEnvelope