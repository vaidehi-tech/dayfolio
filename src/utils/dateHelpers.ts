export interface ClockSnapshot {
  today: string
  todayLabel: string
  year: number
  greeting: string
  dayOfYear: number
}

export function localDate(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

export function createClockSnapshot(date: Date): ClockSnapshot {
  const yearStart = Date.UTC(date.getFullYear(), 0, 1)
  const dateStart = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())
  const dayOfYear = Math.floor((dateStart - yearStart) / 86400000) + 1
  const hour = date.getHours()

  return {
    today: localDate(date),
    todayLabel: date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }),
    year: date.getFullYear(),
    greeting: hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening',
    dayOfYear,
  }
}

export function getCurrentClockSnapshot(): ClockSnapshot {
  return createClockSnapshot(new Date())
}

export function daysInMonth(year: number, monthIndex: number): number {
  return new Date(year, monthIndex + 1, 0).getDate()
}

export function addLocalDays(date: string, amount: number): string {
  const [year, month, day] = date.split('-').map(Number)
  return localDate(new Date(year, month - 1, day + amount, 12))
}

export function recentLocalDates(endDate: string, count: number): string[] {
  return Array.from({ length: count }, (_, index) => addLocalDays(endDate, -index))
}

export function formatLocalDate(date: string): string {
  const [year, month, day] = date.split('-').map(Number)
  return new Date(year, month - 1, day, 12).toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  })
}

export function isFutureDateInCurrentMonth(date: string, today: string): boolean {
  return date.slice(0, 7) === today.slice(0, 7) && date > today
}

export function formatShortDate(date: string): string {
  const [year, month, day] = date.split('-').map(Number)
  return new Date(year, month - 1, day, 12).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  })
}

export function formatShortWeekday(date: string): string {
  const [year, month, day] = date.split('-').map(Number)
  return new Date(year, month - 1, day, 12).toLocaleDateString('en-US', { weekday: 'short' })
}