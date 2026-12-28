import { addLocalDays, formatShortWeekday, recentLocalDates } from './dateHelpers.ts'
import type { SMARTCriteria } from '../types/index'

export interface GoalProgress {
  completedCount: number
  percentage: number
}

export function calculateGoalProgress(
  completedDates: Record<string, boolean>,
  target: number,
): GoalProgress {
  const completedCount = Object.values(completedDates).filter(Boolean).length
  return {
    completedCount,
    percentage: target > 0 ? Math.min(100, Math.round((completedCount / target) * 100)) : 0,
  }
}

export interface WeeklyTaskActivity {
  date: string
  label: string
  completed: number
  recorded: boolean
}

export function buildWeeklyTaskActivity(
  tasks: Record<string, boolean>,
  endDate: string,
  taskIds: string[],
): WeeklyTaskActivity[] {
  return recentLocalDates(endDate, 7).reverse().map((date) => {
    const dateTaskIds = taskIds.map((taskId) => `${date}-${taskId}`)
    return {
      date,
      label: formatShortWeekday(date),
      completed: dateTaskIds.filter((key) => tasks[key]).length,
      recorded: dateTaskIds.some((key) => Object.hasOwn(tasks, key) || Object.hasOwn(tasks, `${key}-awarded`)),
    }
  })
}

export interface TaskCompletionTransition {
  tasks: Record<string, boolean>
  points: number
  awardedPoints: boolean
}

export function toggleTaskCompletion(
  tasks: Record<string, boolean>,
  points: number,
  taskKey: string,
  pointValue = 5,
): TaskCompletionTransition {
  if (tasks[taskKey]) {
    return {
      tasks: { ...tasks, [taskKey]: false },
      points,
      awardedPoints: false,
    }
  }

  const awardedKey = `${taskKey}-awarded`
  const awardedPoints = !tasks[awardedKey]
  return {
    tasks: { ...tasks, [taskKey]: true, [awardedKey]: true },
    points: points + (awardedPoints ? pointValue : 0),
    awardedPoints,
  }
}

export function calculateStreak(tasks: Record<string, boolean>, today: string): number {
  let streak = 0
  for (let offset = 0; offset < 365; offset += 1) {
    const date = addLocalDays(today, -offset)
    const hasActivity = Object.entries(tasks).some(([task, done]) =>
      done && task.startsWith(`${date}-`) && !task.endsWith('-awarded'),
    )
    if (!hasActivity) break
    streak += 1
  }
  return streak
}

export interface SMARTScoreResult {
  score: number
  criteria: Array<{ key: keyof SMARTCriteria; label: string; complete: boolean }>
  missing: Array<{ key: keyof SMARTCriteria; label: string }>
}

export function isMeaningfulSMARTAnswer(value: string | undefined): boolean {
  if (!value) return false
  const normalized = value.trim().replace(/\s+/g, ' ')
  return normalized.length >= 20 && normalized.split(' ').filter(Boolean).length >= 3
}

function isValidSMARTDate(value: string | undefined): boolean {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  const parsed = new Date(Date.UTC(year, month - 1, day))
  return parsed.getUTCFullYear() === year
    && parsed.getUTCMonth() === month - 1
    && parsed.getUTCDate() === day
}

export function calculateSMARTScore(
  criteria: Partial<SMARTCriteria> | undefined,
  deadline: string,
): SMARTScoreResult {
  const checks: SMARTScoreResult['criteria'] = [
    { key: 'specific', label: 'Specific', complete: isMeaningfulSMARTAnswer(criteria?.specific) },
    { key: 'measurable', label: 'Measurable', complete: isMeaningfulSMARTAnswer(criteria?.measurable) },
    { key: 'achievable', label: 'Achievable', complete: isMeaningfulSMARTAnswer(criteria?.achievable) },
    { key: 'relevant', label: 'Relevant', complete: isMeaningfulSMARTAnswer(criteria?.relevant) },
    { key: 'timeBound', label: 'Time-bound', complete: isValidSMARTDate(deadline) || isMeaningfulSMARTAnswer(criteria?.timeBound) },
  ]
  const missing = checks.filter(check => !check.complete).map(({ key, label }) => ({ key, label }))
  return { score: checks.filter(check => check.complete).length * 20, criteria: checks, missing }
}

export function buildGoalCoachSuggestions(
  title: string,
  criteria: Partial<SMARTCriteria> | undefined,
  deadline: string,
  description = '',
): string[] {
  const score = calculateSMARTScore(criteria, deadline)
  const suggestions: string[] = []
  const broadPhrases = ['get better', 'be better', 'improve', 'more often', 'get good', 'do well']
  const normalizedGoalText = `${title} ${description}`.toLowerCase()
  const vaguePhrase = broadPhrases.find(phrase => normalizedGoalText.includes(phrase))

  if (!score.criteria[0].complete) {
    suggestions.push(vaguePhrase
      ? `Replace “${vaguePhrase}” with an observable action and result, such as what you will do and how often.`
      : 'Make the action concrete: name what you will do, where or when you will do it, and what finishing looks like.')
  }
  if (!score.criteria[1].complete) suggestions.push('Choose a simple measure: a count, number of sessions, or a finished item you can record.')
  if (!score.criteria[2].complete) suggestions.push('Write why the time, resources, or smaller steps you have make this goal realistic for you.')
  if (!score.criteria[3].complete) suggestions.push('Add why this matters to you personally and what larger aim it supports.')
  if (!score.criteria[4].complete) suggestions.push('Choose a target date so you have a clear time boundary to review.')
  if (suggestions.length) suggestions.push('A practical first step: choose one small action you can complete this week and record its date.')
  else suggestions.push('Your criteria are filled in. Start with the first small action and mark progress only when you complete it.')
  return suggestions
}