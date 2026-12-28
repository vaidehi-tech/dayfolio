import { addLocalDays, formatShortWeekday, recentLocalDates } from './dateHelpers.ts'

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

export interface WeeklyActivityPoint {
  date: string
  label: string
  completed: number
  total: number
  activity: number
}

export function buildWeeklyActivity(
  tasks: Record<string, boolean>,
  today: string,
  taskIds: string[],
): WeeklyActivityPoint[] {
  return recentLocalDates(today, 7).reverse().map((date) => {
    const completed = taskIds.filter((taskId) => tasks[`${date}-${taskId}`]).length
    return {
      date,
      label: formatShortWeekday(date),
      completed,
      total: taskIds.length,
      activity: taskIds.length ? Math.round((completed / taskIds.length) * 100) : 0,
    }
  })
}