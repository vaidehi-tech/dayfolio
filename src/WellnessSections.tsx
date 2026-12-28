import { useMemo, useState } from 'react'
import {
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Footprints,
  Heart,
  Trash2,
  Utensils,
} from 'lucide-react'
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { addLocalDays, daysInMonth, formatLocalDate, recentLocalDates } from './utils/dateHelpers'
import {
  foodCategories,
  workoutCategories,
  type FoodCategory,
  type FoodEntry,
  type PeriodEntry,
  type WorkoutCategory,
  type WorkoutEntry,
} from './types/wellness'
const symptomOptions = [
  'Cramps', 'Headache', 'Bloating', 'Fatigue', 'Acne',
  'Breast tenderness', 'Mood swings', 'Back pain', 'Nausea',
]

type WellnessDestination = 'Wellness' | 'Workout' | 'Food' | 'Period Tracker'
type WellnessData = {
  moods: Record<string, { mood: string; note: string }>
  tasks: Record<string, boolean>
  workouts: Record<string, WorkoutEntry>
  foodEntries: FoodEntry[]
  periodEntries: PeriodEntry[]
}

function isOneOf<T extends string>(options: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && options.some(option => option === value)
}

function localDayDifference(from: string, to: string): number {
  const [fromYear, fromMonth, fromDay] = from.split('-').map(Number)
  const [toYear, toMonth, toDay] = to.split('-').map(Number)
  const start = Date.UTC(fromYear, fromMonth - 1, fromDay)
  const end = Date.UTC(toYear, toMonth - 1, toDay)
  return Math.round((end - start) / 86_400_000)
}

function workoutSummary(workouts: Record<string, WorkoutEntry>, today: string) {
  const dates = recentLocalDates(today, 7)
  const loggedWorkouts = dates.filter(date => workouts[date]?.didWorkout)
  const minutes = loggedWorkouts.reduce((sum, date) => sum + (workouts[date].durationMinutes ?? 0), 0)
  let streak = 0
  for (let offset = 0; offset < 366; offset += 1) {
    const date = addLocalDays(today, -offset)
    const entry = workouts[date]
    if (entry?.didWorkout) {
      streak += 1
      continue
    }
    if (entry && !entry.didWorkout) continue
    if (offset === 0) continue
    break
  }
  return { count: loggedWorkouts.length, minutes, streak, dates }
}

function dailyWellness(data: WellnessData, date: string, taskKeys: string[]) {
  const mood = data.moods[date] ? 100 : null
  const movement = data.workouts[date] ? 100 : null
  const food = data.foodEntries.some(entry => entry.date === date) ? 100 : null
  const loggedHabitKeys = taskKeys.filter(key => `${date}-${key}` in data.tasks)
  const completedHabits = taskKeys.filter(key => data.tasks[`${date}-${key}`]).length
  const habits = loggedHabitKeys.length ? Math.round((completedHabits / taskKeys.length) * 100) : null
  const components = [mood, movement, food, habits].filter((score): score is number => score !== null)
  return {
    mood,
    movement,
    food,
    habits,
    overall: components.length
      ? Math.round(components.reduce((sum, score) => sum + score, 0) / components.length)
      : null,
    recordedCount: components.length,
  }
}

function positiveMoodMovementInsight(data: WellnessData, dates: string[]): string | null {
  const workoutMoods = dates
    .filter(date => data.workouts[date]?.didWorkout && data.moods[date])
    .map(date => data.moods[date].mood)
  const restMoods = dates
    .filter(date => data.workouts[date]?.didWorkout === false && data.moods[date])
    .map(date => data.moods[date].mood)
  if (workoutMoods.length < 2 || restMoods.length < 2) return null
  const positiveShare = (moods: string[]) =>
    moods.filter(mood => mood === 'Amazing' || mood === 'Happy').length / moods.length
  if (positiveShare(workoutMoods) <= positiveShare(restMoods)) return null
  return 'Your recorded mood check-ins were more positive on workout days than on logged rest days. This is a pattern in your entries, not a cause-and-effect claim.'
}

function createEntryId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

type PeriodPrediction = {
  startDate: string
  endDate: string | null
  daysRemaining: number
  initialEstimate: boolean
  cycleLengthDays: number
}

function estimateNextPeriod(entries: PeriodEntry[], today: string): PeriodPrediction | null {
  const starts = [...new Set(entries.map(entry => entry.startDate).filter(date => date <= today))]
    .sort((first, second) => first.localeCompare(second))
  if (!starts.length) return null
  const recentStarts = starts.slice(-7)
  const intervals = recentStarts.slice(1).map((date, index) => localDayDifference(recentStarts[index], date))
  const validIntervals = intervals.filter(interval => Number.isFinite(interval) && interval > 0)
  const initialEstimate = validIntervals.length === 0
  const averageInterval = initialEstimate
    ? 28
    : Math.round(validIntervals.reduce((sum, interval) => sum + interval, 0) / validIntervals.length)
  const firstEstimate = addLocalDays(starts[starts.length - 1], averageInterval)
  const elapsedSinceEstimate = Math.max(0, localDayDifference(firstEstimate, today))
  const cyclesForward = firstEstimate >= today ? 0 : Math.ceil(elapsedSinceEstimate / averageInterval)
  const startDate = addLocalDays(firstEstimate, cyclesForward * averageInterval)
  const durations = entries
    .filter(entry => entry.endDate && entry.endDate >= entry.startDate)
    .map(entry => localDayDifference(entry.startDate, entry.endDate ?? entry.startDate) + 1)
    .filter(duration => Number.isFinite(duration) && duration > 0)
  const averageDuration = durations.length
    ? Math.round(durations.reduce((sum, duration) => sum + duration, 0) / durations.length)
    : null
  return {
    startDate,
    endDate: averageDuration ? addLocalDays(startDate, averageDuration - 1) : null,
    daysRemaining: Math.max(0, localDayDifference(today, startDate)),
    initialEstimate,
    cycleLengthDays: averageInterval,
  }
}

export function WellnessSnapshot({
  data,
  today,
  taskKeys,
  onNavigate,
  showPeriodLink,
}: {
  data: WellnessData
  today: string
  taskKeys: string[]
  onNavigate: (destination: WellnessDestination) => void
  showPeriodLink: boolean
}) {
  const score = dailyWellness(data, today, taskKeys)
  const components = [
    ['Mood check-in', score.mood],
    ['Movement check-in', score.movement],
    ['Food logged', score.food],
    ['Habits complete', score.habits],
  ] as const
  return (
    <section className="card wellness-snapshot">
      <div className="wellness-snapshot-heading">
        <div>
          <p className="eyebrow">A GENTLE DAILY CHECK-IN</p>
          <h2>Wellness, your way</h2>
        </div>
        <button type="button" className="text-action" onClick={() => onNavigate('Wellness')}>
          View overview <ChevronRight size={15} />
        </button>
      </div>
      <div className="wellness-snapshot-body">
        <div className={`wellness-score-ring ${score.overall === null ? 'is-empty' : ''}`} style={score.overall === null ? undefined : { background: `conic-gradient(var(--accent-primary) ${score.overall * 3.6}deg, var(--border) 0deg)` }}>
          <strong>{score.overall === null ? '—' : score.overall}</strong>
          <span>{score.overall === null ? 'No data yet' : 'recorded score'}</span>
        </div>
        <div className="wellness-score-components">
          {components.map(([label, value]) => (
            <div className="wellness-score-component" key={label}>
              <span>{label}</span>
              <strong>{value === null ? 'Not logged' : `${value}%`}</strong>
            </div>
          ))}
        </div>
      </div>
      <div className="wellness-shortcuts">
        <button type="button" onClick={() => onNavigate('Workout')}><Footprints size={15} /> Workout</button>
        <button type="button" onClick={() => onNavigate('Food')}><Utensils size={15} /> Food</button>
        {showPeriodLink && (
          <button type="button" onClick={() => onNavigate('Period Tracker')}><CalendarDays size={15} /> Period tracker</button>
        )}
      </div>
      <p className="wellness-disclaimer">
        A reflection of what you recorded, not a measure of medical health. Missing entries mean there is not enough information.
      </p>
    </section>
  )
}

export function WellnessSection({
  data,
  today,
  taskKeys,
  onNavigate,
  showPeriodLink,
}: {
  data: WellnessData
  today: string
  taskKeys: string[]
  onNavigate: (destination: WellnessDestination) => void
  showPeriodLink: boolean
}) {
  const dates = recentLocalDates(today, 7).reverse()
  const weeklyData = dates.map(date => ({
    day: new Date(`${date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short' }),
    score: dailyWellness(data, date, taskKeys).overall,
  }))
  const todayScore = dailyWellness(data, today, taskKeys)
  const weeklyWorkouts = workoutSummary(data.workouts, today)
  const periodEstimate = estimateNextPeriod(data.periodEntries, today)
  const recordedPeriodStarts = [...data.periodEntries]
    .map(entry => entry.startDate)
    .filter(date => date <= today)
    .sort()
  const latestPeriodStart = recordedPeriodStarts[recordedPeriodStarts.length - 1]
  const currentCycleDay = latestPeriodStart ? localDayDifference(latestPeriodStart, today) + 1 : null
  const weeklyFood = data.foodEntries.filter(entry => dates.includes(entry.date))
  const categoryCounts = foodCategories.map(category => ({
    category,
    count: weeklyFood.filter(entry => entry.category === category).length,
  }))
  const highestHomePrepared = categoryCounts.find(item => item.category === 'Home-prepared food')
  const rankedFoodCategories = [...categoryCounts].sort((first, second) => second.count - first.count)
  const leadingFoodCategory = rankedFoodCategories[0]
  const observations = [
    weeklyWorkouts.count
      ? `You logged ${weeklyWorkouts.count} workout${weeklyWorkouts.count === 1 ? '' : 's'} this week.`
      : null,
    highestHomePrepared?.count
      && leadingFoodCategory?.category === 'Home-prepared food'
      && leadingFoodCategory.count > (rankedFoodCategories[1]?.count ?? 0)
      ? 'Home-prepared food was your most logged food category this week.'
      : null,
    positiveMoodMovementInsight(data, dates),
  ].filter((observation): observation is string => Boolean(observation))
  const suggestions = [
    !data.workouts[today] ? 'If useful, log any movement—or a rest day. Rest does not reduce your score or streak.' : null,
    !data.foodEntries.some(entry => entry.date === today) ? 'Add food notes only when they help you; there is no need to log every meal.' : null,
    !data.moods[today] ? 'A mood check-in can add context to your week, but it is always optional.' : null,
  ].filter((suggestion): suggestion is string => Boolean(suggestion))

  return (
    <>
      <div className="section-heading">
        <div><p className="eyebrow">PATTERNS WITH KINDNESS</p><h1>Wellness</h1><p>A reflection of your recorded routines—not a health assessment.</p></div>
      </div>
      <div className="wellness-page-grid">
        <section className="card wellness-today-card">
          <div className="wellness-today-score">
            <div className={`wellness-score-ring wellness-score-ring-large ${todayScore.overall === null ? 'is-empty' : ''}`} style={todayScore.overall === null ? undefined : { background: `conic-gradient(var(--accent-primary) ${todayScore.overall * 3.6}deg, var(--border) 0deg)` }}>
              <strong>{todayScore.overall === null ? '—' : todayScore.overall}</strong>
              <span>{todayScore.overall === null ? 'Insufficient data' : 'daily score'}</span>
            </div>
            <div>
              <p className="eyebrow">TODAY · {formatLocalDate(today)}</p>
              <h2>Your day, at a glance</h2>
              <p>{todayScore.recordedCount
                ? `Based on ${todayScore.recordedCount} of 4 recorded components.`
                : 'No components are recorded yet. Add what feels useful.'}</p>
            </div>
          </div>
          <div className="wellness-component-grid">
            {[
              ['Mood check-in', todayScore.mood, 'A mood was recorded'],
              ['Movement check-in', todayScore.movement, 'Workout or rest day recorded'],
              ['Food logged', todayScore.food, 'At least one food entry'],
              ['Habits complete', todayScore.habits, 'Of your four daily habits'],
            ].map(([label, value, detail]) => (
              <div className="wellness-component card" key={String(label)}>
                <span>{label}</span>
                <strong>{value === null ? 'Not enough data' : `${value}%`}</strong>
                <small>{detail}</small>
              </div>
            ))}
          </div>
        </section>
        {showPeriodLink && (
          <button type="button" className="wellness-period-link card" onClick={() => onNavigate('Period Tracker')}>
            <CalendarDays size={19} />
            <span>
              <strong>Period tracker</strong>
              <small>{periodEstimate
                ? `Estimated next period · ${formatLocalDate(periodEstimate.startDate)} · ${periodEstimate.daysRemaining} days remaining${currentCycleDay ? ` · Cycle day ${currentCycleDay}` : ''}`
                : 'Record a period to see your personal cycle estimate.'}</small>
            </span>
            <ChevronRight size={17} />
          </button>
        )}
        <section className="card wellness-chart-card">
          <div className="card-heading"><div><p className="eyebrow">RECORDED CONSISTENCY</p><h2>Seven-day trend</h2></div></div>
          <div className="wellness-chart">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={weeklyData} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                <defs>
                  <linearGradient id="wellnessTrend" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="var(--accent-primary)" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="var(--accent-primary)" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--graph-grid)" />
                <XAxis dataKey="day" axisLine={false} tickLine={false} />
                <YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} axisLine={false} tickLine={false} />
                <Tooltip formatter={value => value == null ? 'Not enough data' : `${value}%`} />
                <Area type="monotone" dataKey="score" stroke="var(--accent-primary)" strokeWidth={3} fill="url(#wellnessTrend)" connectNulls={false} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
          <p className="wellness-disclaimer">Each point averages only available components; unlogged data is left out, not counted as zero.</p>
          <details className="wellness-scoring-details">
            <summary>How the score is calculated</summary>
            <p>Mood, movement, and food each count as a recorded check-in when present; their category or mood is never graded. Habits are completed items out of four. The daily score is the average of available components only.</p>
          </details>
        </section>
        <section className="card wellness-panel">
          <div className="card-heading"><div><p className="eyebrow">MOVEMENT</p><h2>Your workout rhythm</h2></div><button type="button" className="text-action" onClick={() => onNavigate('Workout')}>Open <ChevronRight size={15} /></button></div>
          <div className="wellness-movement-stats">
            <div><strong>{weeklyWorkouts.count}</strong><span>workouts this week</span></div>
            <div><strong>{weeklyWorkouts.minutes}</strong><span>minutes recorded</span></div>
            <div><strong>{weeklyWorkouts.streak}</strong><span>session streak</span></div>
          </div>
          <p className="wellness-disclaimer">Logged rest days do not break your workout streak.</p>
        </section>
        <section className="card wellness-panel">
          <div className="card-heading"><div><p className="eyebrow">FOOD NOTES</p><h2>This week's entries</h2></div><button type="button" className="text-action" onClick={() => onNavigate('Food')}>Open <ChevronRight size={15} /></button></div>
          {categoryCounts.some(item => item.count) ? (
            <div className="food-distribution">
              {categoryCounts.map(item => (
                <div className="food-distribution-row" key={item.category}>
                  <span>{item.category}</span><div className="food-distribution-track"><i style={{ width: `${weeklyFood.length ? item.count / weeklyFood.length * 100 : 0}%` }} /></div><strong>{item.count}</strong>
                </div>
              ))}
            </div>
          ) : <p className="empty-state">No food entries this week. Unlogged meals are simply unknown.</p>}
          <p className="wellness-disclaimer">This is a record of categories logged, not a nutritional assessment.</p>
        </section>
        <section className="card wellness-observations">
          <div className="card-heading"><div><p className="eyebrow">OBSERVATIONS</p><h2>Patterns you recorded</h2></div><Heart size={19} /></div>
          {observations.length
            ? <ul>{observations.map(observation => <li key={observation}>{observation}</li>)}</ul>
            : <p>As you add entries, supported patterns will appear here. Missing entries are not treated as negative.</p>}
          {suggestions.length > 0 && <div className="wellness-suggestions"><strong>Gentle ideas</strong><ul>{suggestions.map(suggestion => <li key={suggestion}>{suggestion}</li>)}</ul></div>}
        </section>
      </div>
    </>
  )
}

export function WorkoutSection({
  workouts,
  today,
  onSave,
  onDelete,
}: {
  workouts: Record<string, WorkoutEntry>
  today: string
  onSave: (date: string, entry: WorkoutEntry) => void
  onDelete: (date: string) => void
}) {
  const [selectedDate, setSelectedDate] = useState(today)
  const [editing, setEditing] = useState(false)
  const [category, setCategory] = useState<WorkoutCategory | ''>('')
  const [duration, setDuration] = useState('')
  const [note, setNote] = useState('')
  const [weekOffset, setWeekOffset] = useState(0)
  const selectedEntry = workouts[selectedDate]
  const summary = workoutSummary(workouts, today)
  const weekEnd = addLocalDays(today, weekOffset * 7)
  const week = recentLocalDates(weekEnd, 7).reverse()

  const beginWorkout = () => {
    setCategory(selectedEntry?.category ?? '')
    setDuration(selectedEntry?.durationMinutes?.toString() ?? '')
    setNote(selectedEntry?.note ?? '')
    setEditing(true)
  }
  const saveWorkout = () => {
    if (!isOneOf(workoutCategories, category)) return
    const minutes = duration.trim() ? Number(duration) : undefined
    if (minutes !== undefined && (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440)) return
    onSave(selectedDate, {
      didWorkout: true,
      category,
      ...(minutes === undefined ? {} : { durationMinutes: minutes }),
      ...(note.trim() ? { note: note.trim() } : {}),
    })
    setEditing(false)
  }

  return (
    <>
      <div className="section-heading"><div><p className="eyebrow">MOVE AT YOUR OWN PACE</p><h1>Workout</h1><p>Every kind of movement counts. Rest days count too.</p></div></div>
      <div className="wellness-stats-row">
        <div className="card wellness-stat"><strong>{summary.count}</strong><span>workouts this week</span></div>
        <div className="card wellness-stat"><strong>{summary.minutes}</strong><span>minutes recorded</span></div>
        <div className="card wellness-stat"><strong>{summary.streak}</strong><span>workout streak · rest days don't break it</span></div>
      </div>
      <section className="card workout-card">
        <div className="card-heading">
          <div><p className="eyebrow">{weekOffset ? 'PAST WEEK' : 'THIS WEEK'}</p><h2>Movement check-ins</h2></div>
          <div className="workout-week-controls">
            <button type="button" aria-label="Previous week" onClick={() => { setWeekOffset(offset => offset - 1); setSelectedDate(date => addLocalDays(date, -7)); setEditing(false) }}><ChevronLeft size={17} /></button>
            <button type="button" aria-label="Next week" disabled={weekOffset === 0} onClick={() => { setWeekOffset(offset => Math.min(0, offset + 1)); setSelectedDate(date => addLocalDays(date, 7)); setEditing(false) }}><ChevronRight size={17} /></button>
          </div>
        </div>
        <div className="workout-week">
          {week.map(date => (
            <button type="button" key={date} className={`workout-day ${selectedDate === date ? 'selected' : ''} ${workouts[date]?.didWorkout ? 'worked-out' : workouts[date] ? 'rest-day' : ''}`} onClick={() => { setSelectedDate(date); setEditing(false) }}>
              <small>{new Date(`${date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short' })}</small>
              <strong>{Number(date.slice(-2))}</strong>
              <span>{workouts[date]?.didWorkout ? <Check size={14} /> : workouts[date] ? 'Rest' : '—'}</span>
            </button>
          ))}
        </div>
        <div className="workout-question">
          <p className="eyebrow">{selectedDate === today ? 'TODAY' : formatLocalDate(selectedDate)}</p>
          <h2>Did you work out{selectedDate === today ? ' today' : ' this day'}?</h2>
          {!editing && (
            <div className="workout-answer-buttons">
              <button type="button" className={`primary-button ${selectedEntry?.didWorkout ? 'selected-answer' : ''}`} onClick={beginWorkout}>Yes, I worked out</button>
              <button type="button" className={`secondary-button ${selectedEntry && !selectedEntry.didWorkout ? 'selected-answer' : ''}`} onClick={() => { onSave(selectedDate, { didWorkout: false }); setEditing(false) }}>No, I rested</button>
            </div>
          )}
          {editing && (
            <div className="workout-form">
              <label>Workout category
                <select value={category} onChange={event => setCategory(event.target.value as WorkoutCategory | '')}>
                  <option value="">Choose a category</option>
                  {workoutCategories.map(option => <option key={option}>{option}</option>)}
                </select>
              </label>
              <label>Duration in minutes <span className="optional-label">Optional</span>
                <input type="number" min="1" max="1440" step="1" value={duration} onChange={event => setDuration(event.target.value)} placeholder="e.g. 30" />
              </label>
              <label className="workout-note">Note <span className="optional-label">Optional</span>
                <textarea value={note} onChange={event => setNote(event.target.value)} placeholder="Anything you'd like to remember?" rows={3} />
              </label>
              <div className="workout-form-actions">
                <button type="button" className="secondary-button" onClick={() => setEditing(false)}>Cancel</button>
                <button type="button" className="primary-button" disabled={!isOneOf(workoutCategories, category) || Boolean(duration && (!Number.isInteger(Number(duration)) || Number(duration) < 1 || Number(duration) > 1440))} onClick={saveWorkout}>Save workout <Check size={16} /></button>
              </div>
            </div>
          )}
          {selectedEntry && !editing && (
            <div className="workout-saved-entry">
              <span>{selectedEntry.didWorkout
                ? `${selectedEntry.category ?? 'Workout'}${selectedEntry.durationMinutes ? ` · ${selectedEntry.durationMinutes} min` : ''}`
                : 'Rest day recorded — no streak pressure.'}</span>
              {selectedEntry.note && <small>{selectedEntry.note}</small>}
              <div>
                {selectedEntry.didWorkout && <button type="button" onClick={beginWorkout}>Edit</button>}
                <button type="button" aria-label="Delete workout entry" onClick={() => onDelete(selectedDate)}><Trash2 size={15} /> Delete</button>
              </div>
            </div>
          )}
        </div>
      </section>
    </>
  )
}

export function FoodSection({
  foodEntries,
  today,
  onSave,
  onDelete,
}: {
  foodEntries: FoodEntry[]
  today: string
  onSave: (entry: FoodEntry) => void
  onDelete: (id: string) => void
}) {
  const [editingId, setEditingId] = useState<string | null>(null)
  const [category, setCategory] = useState<FoodCategory>('Healthy food')
  const [selectedFood, setSelectedFood] = useState('')
  const [customName, setCustomName] = useState('')
  const entries = foodEntries.filter(entry => entry.date === today)
  const counts = foodCategories.map(item => ({ category: item, count: entries.filter(entry => entry.category === item).length }))
  const pastDates = [...new Set(foodEntries.filter(entry => entry.date < today).map(entry => entry.date))].sort((a, b) => b.localeCompare(a))
  const commonFoods: Record<FoodCategory, string[]> = {
    'Junk food': ['Burger', 'Pizza', 'Fries', 'Sandwich', 'Noodles', 'Chips', 'Chocolate', 'Ice cream'],
    'Healthy food': ['Salad', 'Fruits', 'Nuts', 'Eggs', 'Oats', 'Sprouts', 'Vegetables'],
    'Home-prepared food': ['Roti', 'Dal', 'Rice', 'Sabzi', 'Khichdi', 'Poha', 'Upma', 'Homemade meal'],
    Beverages: ['Coffee', 'Tea', 'Juice', 'Milk', 'Smoothie', 'Soft drink'],
  }
  const nameToSave = customName.trim() || selectedFood

  const resetEditor = () => {
    setEditingId(null)
    setSelectedFood('')
    setCustomName('')
    setCategory('Healthy food')
  }
  const saveEntry = () => {
    if (!nameToSave) return
    const existing = editingId ? foodEntries.find(entry => entry.id === editingId) : undefined
    onSave({
      ...existing,
      id: existing?.id ?? createEntryId('food'),
      date: existing?.date ?? today,
      name: nameToSave,
      category,
    })
    resetEditor()
  }
  const editEntry = (entry: FoodEntry) => {
    setEditingId(entry.id)
    setCategory(entry.category)
    if (commonFoods[entry.category].includes(entry.name)) {
      setSelectedFood(entry.name)
      setCustomName('')
    } else {
      setSelectedFood('')
      setCustomName(entry.name)
    }
  }
  const deleteEntry = (id: string) => {
    onDelete(id)
    if (editingId === id) resetEditor()
  }

  return (
    <>
      <div className="section-heading">
        <div><p className="eyebrow">NOTICE, DON'T JUDGE</p><h1>Food</h1><p>A quick, kind record of what you ate today.</p></div>
      </div>
      <div className="wellness-stats-row food-summary">
        <div className="card wellness-stat"><strong>{entries.length}</strong><span>food entries today</span></div>
        {counts.map(item => <div className="card wellness-stat" key={item.category}><strong>{item.count}</strong><span>{item.category}</span></div>)}
      </div>
      <div className="food-layout">
        <section className="card food-quick-card">
          <div className="card-heading"><div><p className="eyebrow">{editingId ? 'EDIT FOOD ENTRY' : 'QUICK ADD'}</p><h2>{editingId ? 'Update your food' : 'What did you eat?'}</h2></div><Utensils size={19} /></div>
          <div className="food-category-chips" aria-label="Food category">
            {foodCategories.map(item => <button type="button" key={item} className={category === item ? 'selected' : ''} aria-pressed={category === item} onClick={() => { setCategory(item); setSelectedFood(''); setCustomName('') }}>{item}</button>)}
          </div>
          <p className="food-choice-label">Choose a common food</p>
          <div className="food-choice-chips">
            {commonFoods[category].map(item => <button type="button" key={item} className={selectedFood === item ? 'selected' : ''} aria-pressed={selectedFood === item} onClick={() => { setSelectedFood(item); setCustomName('') }}>{item}</button>)}
          </div>
          <label className="food-custom-name">Or add a custom food
            <input aria-label="Custom food name" value={customName} onChange={event => { setCustomName(event.target.value); setSelectedFood('') }} placeholder="Type a food name" />
          </label>
          <div className="food-save-row">
            {nameToSave && <span className="food-selected-preview">{nameToSave}<small>{category}</small></span>}
            <button type="button" className="primary-button" disabled={!nameToSave} onClick={saveEntry}>{editingId ? 'Update entry' : 'Save food'} <Check size={16} /></button>
            {editingId && <button type="button" className="secondary-button" onClick={resetEditor}>Cancel</button>}
          </div>
        </section>
        <section className="card food-entry-list">
          <div className="card-heading"><div><p className="eyebrow">TODAY · {formatLocalDate(today)}</p><h2>Today's entries</h2></div><span className="food-entry-count">{entries.length}</span></div>
          {entries.length ? entries.map(entry => (
            <article className="food-entry" key={entry.id}>
              <div className="food-entry-mark" />
              <div className="food-entry-copy"><strong>{entry.name}</strong><span>{entry.category}</span></div>
              <div className="food-entry-actions"><button type="button" onClick={() => editEntry(entry)}>Edit</button><button type="button" aria-label={`Delete ${entry.name}`} onClick={() => deleteEntry(entry.id)}><Trash2 size={14} /></button></div>
            </article>
          )) : <p className="empty-state">No food logged yet. Pick a category and tap a food to get started.</p>}
          {pastDates.length > 0 && (
            <details className="food-history">
              <summary>Earlier food history <span>{foodEntries.length - entries.length} entries</span></summary>
              <div className="food-history-list">
                {pastDates.map(date => (
                  <div className="food-history-day" key={date}>
                    <h3>{formatLocalDate(date)}</h3>
                    {foodEntries.filter(entry => entry.date === date).map(entry => (
                      <article className="food-entry" key={entry.id}>
                        <div className="food-entry-mark" />
                        <div className="food-entry-copy"><strong>{entry.name}</strong><span>{entry.category}</span></div>
                        <div className="food-entry-actions"><button type="button" onClick={() => editEntry(entry)}>Edit</button><button type="button" aria-label={`Delete ${entry.name}`} onClick={() => deleteEntry(entry.id)}><Trash2 size={14} /></button></div>
                      </article>
                    ))}
                  </div>
                ))}
              </div>
            </details>
          )}
        </section>
      </div>
    </>
  )
}

export function PeriodTrackerSection({
  periodEntries,
  today,
  onSave,
  onDelete,
}: {
  periodEntries: PeriodEntry[]
  today: string
  onSave: (entry: PeriodEntry) => void
  onDelete: (id: string) => void
}) {
  const initialDate = new Date(`${today}T12:00:00`)
  const [month, setMonth] = useState({ year: initialDate.getFullYear(), monthIndex: initialDate.getMonth() })
  const [editingId, setEditingId] = useState<string | null>(null)
  const [startDate, setStartDate] = useState(today)
  const [endDate, setEndDate] = useState('')
  const [symptoms, setSymptoms] = useState<string[]>([])
  const [note, setNote] = useState('')
  const starts = periodEntries.map(entry => entry.startDate).filter(date => date <= today).sort()
  const latestStart = starts[starts.length - 1]
  const cycleDay = latestStart ? localDayDifference(latestStart, today) + 1 : null
  const prediction = estimateNextPeriod(periodEntries, today)
  const estimatedPeriodDates = new Set<string>()
  if (prediction) {
    let estimateDate = prediction.startDate
    const estimatedEnd = prediction.endDate ?? prediction.startDate
    while (estimateDate <= estimatedEnd) {
      estimatedPeriodDates.add(estimateDate)
      estimateDate = addLocalDays(estimateDate, 1)
    }
  }
  const chronologicalPeriods = [...periodEntries].sort((first, second) => first.startDate.localeCompare(second.startDate))
  const periodHistory = chronologicalPeriods.map((entry, index) => ({
    ...entry,
    cycleLengthDays: chronologicalPeriods[index + 1]
      ? localDayDifference(entry.startDate, chronologicalPeriods[index + 1].startDate)
      : null,
  })).reverse()
  const monthStart = new Date(month.year, month.monthIndex, 1)
  const days = daysInMonth(month.year, month.monthIndex)
  const leadingBlanks = monthStart.getDay()
  const monthKey = `${month.year}-${String(month.monthIndex + 1).padStart(2, '0')}`
  const previousMonth = () => setMonth(current => current.monthIndex === 0
    ? { year: current.year - 1, monthIndex: 11 }
    : { ...current, monthIndex: current.monthIndex - 1 })
  const nextMonth = () => setMonth(current => current.monthIndex === 11
    ? { year: current.year + 1, monthIndex: 0 }
    : { ...current, monthIndex: current.monthIndex + 1 })
  const resetForm = () => {
    setEditingId(null)
    setStartDate(today)
    setEndDate('')
    setSymptoms([])
    setNote('')
  }
  const savePeriod = () => {
    if (!startDate || (endDate && endDate < startDate)) return
    onSave({
      id: editingId ?? createEntryId('period'),
      startDate,
      endDate: endDate || null,
      symptoms,
      note: note.trim(),
    })
    resetForm()
  }
  const editPeriod = (entry: PeriodEntry) => {
    setEditingId(entry.id)
    setStartDate(entry.startDate)
    setEndDate(entry.endDate ?? '')
    setSymptoms(entry.symptoms)
    setNote(entry.note)
  }
  const deletePeriod = (id: string) => {
    onDelete(id)
    if (editingId === id) resetForm()
  }
  const periodDates = useMemo(() => {
    const marked = new Set<string>()
    for (const entry of periodEntries) {
      const end = entry.endDate ?? entry.startDate
      if (end < entry.startDate || localDayDifference(entry.startDate, end) > 366) continue
      let date = entry.startDate
      while (date <= end) {
        marked.add(date)
        date = addLocalDays(date, 1)
      }
    }
    return marked
  }, [periodEntries])
  const periodStarts = new Set(periodEntries.map(entry => entry.startDate))

  return (
    <>
      <div className="section-heading"><div><p className="eyebrow">OPTIONAL & PRIVATE</p><h1>Period Tracker</h1><p>Your cycle notes, stored with your signed-in Dayfolio account.</p></div></div>
      <div className="cycle-layout">
        <div className="cycle-calendar-column">
          <section className="card cycle-prediction-card">
            <p className="eyebrow">PERSONAL ESTIMATE</p>
            <h2>Estimated Next Period</h2>
            {prediction ? (
              <>
                <strong className="cycle-prediction-date">
                  {formatLocalDate(prediction.startDate)}
                  {prediction.endDate && ` – ${formatLocalDate(prediction.endDate)}`}
                </strong>
                <span className="cycle-days-remaining">
                  Approximately {prediction.daysRemaining} day{prediction.daysRemaining === 1 ? '' : 's'} remaining.
                </span>
                <small>{prediction.initialEstimate
                  ? 'Initial estimate based on a 28-day default; it will adapt as you add cycle history.'
                  : `Based on an average ${prediction.cycleLengthDays}-day gap between recorded starts.`}</small>
              </>
            ) : (
              <p>Record a period start to create an initial estimate. Another start will help personalize it.</p>
            )}
            {cycleDay && <span className="cycle-current-day">Current cycle · Day {cycleDay}</span>}
            <p className="cycle-estimate-note">An estimate for personal reflection—not a medical fact or diagnosis.</p>
          </section>
          <section className="card cycle-calendar-card">
            <div className="cycle-month-header"><button type="button" aria-label="Previous month" onClick={previousMonth}><ChevronLeft size={18} /></button><h2>{monthStart.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</h2><button type="button" aria-label="Next month" onClick={nextMonth}><ChevronRight size={18} /></button></div>
            <div className="cycle-calendar">
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(day => <span className="cycle-weekday" key={day}>{day}</span>)}
              {Array.from({ length: leadingBlanks }, (_, index) => <span className="cycle-day-placeholder" key={`blank-${index}`} />)}
              {Array.from({ length: days }, (_, index) => {
                const date = `${monthKey}-${String(index + 1).padStart(2, '0')}`
                const isPeriod = periodDates.has(date)
                const isStart = periodStarts.has(date)
                const isEstimated = estimatedPeriodDates.has(date)
                return <button type="button" key={date} title={`${formatLocalDate(date)}${isPeriod ? ' · recorded period' : ''}${isEstimated ? ' · estimated period' : ''}${date === today ? ' · today' : ''}`} className={`cycle-day ${isPeriod ? 'period-day' : ''} ${isStart ? 'period-start' : ''} ${isEstimated ? 'estimated-period' : ''} ${date === today ? 'cycle-today' : ''}`} onClick={() => { setEditingId(null); setStartDate(date); setEndDate(''); setSymptoms([]); setNote('') }}>{index + 1}</button>
              })}
            </div>
            <div className="cycle-legend"><span><i className="period-legend-mark" />Recorded days</span><span><i className="estimate-legend-mark" />Estimated days</span><span><i className="today-legend-mark" />Today</span></div>
          </section>
        </div>
        <aside className="cycle-side">
          <section className="card period-form-card">
            <p className="eyebrow">{editingId ? 'EDIT PERIOD RECORD' : 'ADD PERIOD RECORD'}</p><h2>{editingId ? 'Update your dates' : 'Record a period'}</h2>
            <label>Start date<input type="date" value={startDate} onChange={event => setStartDate(event.target.value)} required /></label>
            <label>End date <span className="optional-label">Optional until known</span><input type="date" value={endDate} min={startDate} onChange={event => setEndDate(event.target.value)} /></label>
            <div className="symptom-picker">
              <div className="symptom-picker-heading"><strong>Symptoms</strong><span className="optional-label">Optional</span></div>
              <div className="symptom-chip-grid">
                {symptomOptions.map(item => {
                  const selected = symptoms.includes(item)
                  return <button type="button" key={item} className={selected ? 'selected' : ''} aria-pressed={selected} onClick={() => setSymptoms(current => current.includes(item) ? current.filter(value => value !== item) : [...current, item])}>
                    <span className="symptom-selection-mark">{selected && <Check size={12} />}</span><span>{item}</span>
                  </button>
                })}
              </div>
            </div>
            <label>Personal note <span className="optional-label">Optional</span><textarea rows={3} value={note} onChange={event => setNote(event.target.value)} placeholder="Only what you want to remember" /></label>
            <div className="food-form-actions"><button type="button" className="primary-button" disabled={!startDate || Boolean(endDate && endDate < startDate)} onClick={savePeriod}>{editingId ? 'Save changes' : 'Save period'} <Check size={16} /></button>{editingId && <button type="button" className="secondary-button" onClick={resetForm}>Cancel</button>}</div>
          </section>
        </aside>
      </div>
      <section className="card period-history-card">
        <div className="card-heading"><div><p className="eyebrow">YOUR RECORDS</p><h2>Period history</h2></div><CalendarDays size={19} /></div>
        {periodHistory.length ? periodHistory.map(entry => (
          <article className="period-history-entry" key={entry.id}>
            <div>
              <strong>{formatLocalDate(entry.startDate)}{entry.endDate ? ` – ${formatLocalDate(entry.endDate)}` : ' · end date not added'}</strong>
              {entry.cycleLengthDays && <span className="period-cycle-length">Cycle length to next start · {entry.cycleLengthDays} days</span>}
              {(entry.symptoms.length > 0 || entry.note) && <small>{[entry.symptoms.join(', '), entry.note].filter(Boolean).join(' · ')}</small>}
            </div>
            <div><button type="button" onClick={() => editPeriod(entry)}>Edit</button><button type="button" aria-label="Delete period record" onClick={() => deletePeriod(entry.id)}><Trash2 size={15} /></button></div>
          </article>
        )) : <p className="empty-state">No period records yet. Tracking is optional and can be turned off in Settings at any time.</p>}
      </section>
    </>
  )
}
