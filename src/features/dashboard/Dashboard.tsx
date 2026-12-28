import {
  Activity,
  BookOpen,
  Check,
  ChevronRight,
  Droplets,
  Footprints,
  Heart,
  Sparkles,
  Sun,
  Target,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type { AppView } from '../../types/index'
import { buildWeeklyActivity } from '../../utils/calculations'
import { formatShortDate } from '../../utils/dateHelpers'
import PageHeader from '../../components/layout/PageHeader'
import './dashboard.css'

interface DashboardTracker {
  id: string
  name: string
  target: number
  entries: Record<string, number>
}

interface DashboardGoal {
  id: string
  title: string
  category: string
  target: number
  completed: Record<string, boolean>
}

interface DashboardJournalEntry {
  text: string
  gratitude: string
  highlight: string
}

interface DashboardMoodEntry {
  mood: string
  note: string
}

export interface DashboardData {
  preferences: { name: string; moodColors: Record<string, string> }
  points: number
  tasks: Record<string, boolean>
  trackers: DashboardTracker[]
  goals: DashboardGoal[]
  moods: Record<string, DashboardMoodEntry>
  journals: Record<string, DashboardJournalEntry>
}

interface DashboardProps {
  data: DashboardData
  today: string
  todayLabel: string
  dayOfYear: number
  greeting: string
  completion: number
  completedCount: number
  taskIds: string[]
  streak: number
  onToggleTask: (id: string) => void
  onNavigate: (view: AppView) => void
  onCheckIn: () => void
}

const taskDefinitions: Record<string, { label: string; icon: LucideIcon }> = {
  water: { label: 'Drink water', icon: Droplets },
  move: { label: 'Move your body', icon: Footprints },
  study: { label: 'Study session', icon: BookOpen },
  journal: { label: 'Write a journal', icon: Heart },
}

function MetricCard({
  icon: Icon,
  label,
  value,
  detail,
  tone,
}: {
  icon: LucideIcon
  label: string
  value: string | number
  detail: string
  tone: 'sage' | 'lavender' | 'coral' | 'amber'
}) {
  return (
    <article className="iq-metric-card">
      <span className={`iq-metric-icon ${tone}`}><Icon size={18} strokeWidth={1.8} /></span>
      <div className="iq-metric-copy">
        <span className="iq-metric-label">{label}</span>
        <strong>{value}</strong>
        <small>{detail}</small>
      </div>
    </article>
  )
}

function getTaskDetail(id: string, data: DashboardData, today: string): string {
  if (id === 'journal') return data.journals[today]?.text ? 'Reflection saved' : 'A private moment to reflect'
  const tracker = data.trackers.find((item) => item.id === id)
  if (!tracker) return 'Add a small moment to your day'
  const value = tracker.entries[today]
  return value === undefined ? `Target: ${tracker.target}` : `${value} of ${tracker.target} today`
}

function RecentActivity({ data, onNavigate }: { data: DashboardData; onNavigate: (view: AppView) => void }) {
  const activity = [
    ...Object.entries(data.moods).map(([date, entry]) => ({
      id: `mood-${date}`,
      date,
      title: 'Mood check-in',
      detail: entry.mood,
      icon: Heart,
      tone: 'lavender',
      view: 'Year in Pixels' as AppView,
    })),
    ...Object.entries(data.journals).filter(([, entry]) => entry.text || entry.gratitude || entry.highlight).map(([date]) => ({
      id: `journal-${date}`,
      date,
      title: 'Journal reflection',
      detail: 'A note from your day',
      icon: BookOpen,
      tone: 'sage',
      view: 'Daily Journal' as AppView,
    })),
    ...data.trackers.flatMap((tracker) => Object.entries(tracker.entries).map(([date, value]) => ({
      id: `tracker-${tracker.id}-${date}`,
      date,
      title: tracker.name,
      detail: `${value} of ${tracker.target}`,
      icon: Activity,
      tone: 'amber',
      view: 'My Trackers' as AppView,
    }))),
  ].sort((first, second) => second.date.localeCompare(first.date)).slice(0, 4)

  return (
    <section className="iq-dashboard-panel iq-recent-panel">
      <div className="iq-panel-heading">
        <div>
          <p className="iq-eyebrow">A LITTLE LOOK BACK</p>
          <h2>Recent activity</h2>
        </div>
      </div>
      {activity.length ? (
        <div className="iq-activity-list">
          {activity.map(({ id, date, title, detail, icon: Icon, tone, view }) => (
            <button key={id} type="button" className="iq-activity-item" onClick={() => onNavigate(view)}>
              <span className={`iq-activity-icon ${tone}`}><Icon size={17} /></span>
              <span className="iq-activity-copy"><strong>{title}</strong><small>{detail}</small></span>
              <time dateTime={date}>{formatShortDate(date)}</time>
            </button>
          ))}
        </div>
      ) : (
        <p className="iq-empty-activity">Your check-ins, reflections, and tracker entries will gather here.</p>
      )}
    </section>
  )
}

export default function Dashboard({
  data,
  today,
  todayLabel,
  dayOfYear,
  greeting,
  completion,
  completedCount,
  taskIds,
  streak,
  onToggleTask,
  onNavigate,
  onCheckIn,
}: DashboardProps) {
  const todayMood = data.moods[today]?.mood
  const weeklyActivity = buildWeeklyActivity(data.tasks, today, taskIds)
  const goals = data.goals.slice(0, 3).map((goal) => {
    const completed = Object.values(goal.completed).filter(Boolean).length
    return { ...goal, completed, progress: goal.target > 0 ? Math.min(100, Math.round((completed / goal.target) * 100)) : 0 }
  })
  const currentTracker = data.trackers.find((tracker) => tracker.entries[today] !== undefined)

  return (
    <div className="iq-dashboard">
      <PageHeader
        className="iq-dashboard-header"
        eyebrow={`${todayLabel}  ·  DAY ${dayOfYear}`}
        title={`${greeting}, ${data.preferences.name || 'there'}`}
        description="Understand yourself. Grow every day."
        actions={<button className="iq-primary-button" type="button" onClick={onCheckIn}><Sun size={17} /> Check in</button>}
      />

      <section className="iq-metric-grid" aria-label="Today's summary">
        <MetricCard icon={Check} label="Daily completion" value={`${completion}%`} detail={`${completedCount} of ${taskIds.length} activities`} tone="sage" />
        <MetricCard icon={Sparkles} label="Growth points" value={data.points.toLocaleString()} detail="Earned through your daily practice" tone="lavender" />
        <MetricCard icon={Heart} label="Today's mood" value={todayMood || 'Not checked in'} detail={todayMood ? 'Your reflection for today' : 'Make a moment for yourself'} tone="coral" />
        <MetricCard icon={Target} label="Current streak" value={`${streak} ${streak === 1 ? 'day' : 'days'}`} detail="Consecutive days with activity" tone="amber" />
      </section>

      <div className="iq-dashboard-grid">
        <section className="iq-dashboard-panel iq-plan-panel">
          <div className="iq-panel-heading">
            <div>
              <p className="iq-eyebrow">TODAY</p>
              <h2>Your daily rhythm</h2>
            </div>
            <button className="iq-text-link" type="button" onClick={() => onNavigate('My Trackers')}>All trackers <ChevronRight size={16} /></button>
          </div>
          <div className="iq-task-list">
            {taskIds.map((id) => {
              const task = taskDefinitions[id] ?? { label: id, icon: Check }
              const Icon = task.icon
              const isComplete = Boolean(data.tasks[`${today}-${id}`])
              const pointsAlreadyEarned = Boolean(data.tasks[`${today}-${id}-awarded`])
              return (
                <button key={id} type="button" className={`iq-task-item${isComplete ? ' is-complete' : ''}`} aria-pressed={isComplete} onClick={() => onToggleTask(id)}>
                  <span className="iq-task-check">{isComplete && <Check size={14} />}</span>
                  <span className="iq-task-icon"><Icon size={17} /></span>
                  <span className="iq-task-copy"><strong>{task.label}</strong><small>{getTaskDetail(id, data, today)}</small></span>
                  <span className="iq-task-points">{pointsAlreadyEarned ? 'Earned' : '+5'}</span>
                </button>
              )
            })}
          </div>
        </section>

        <section className="iq-dashboard-panel iq-week-panel">
          <div className="iq-panel-heading">
            <div>
              <p className="iq-eyebrow">YOUR PRACTICE</p>
              <h2>This week</h2>
            </div>
            <span className="iq-week-total">{weeklyActivity.reduce((sum, day) => sum + day.completed, 0)} activities</span>
          </div>
          <div className="iq-chart-wrap">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={weeklyActivity} margin={{ top: 8, right: 4, left: -24, bottom: 0 }}>
                <defs>
                  <linearGradient id="innerquest-activity" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#9282A5" stopOpacity={0.25} />
                    <stop offset="95%" stopColor="#9282A5" stopOpacity={0.015} />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} stroke="#ECEAE5" />
                <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fill: '#85847F', fontSize: 11 }} />
                <YAxis domain={[0, 100]} hide />
                <Tooltip formatter={(value) => [`${value}%`, 'Daily completion']} contentStyle={{ border: '1px solid #E8E5DF', borderRadius: 10, fontSize: 12 }} />
                <Area type="monotone" dataKey="activity" stroke="#8D7E9F" strokeWidth={2.5} fill="url(#innerquest-activity)" activeDot={{ r: 4, fill: '#8D7E9F' }} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
          {weeklyActivity.every((day) => day.completed === 0) && <p className="iq-chart-empty">Complete a daily activity to begin your weekly view.</p>}
        </section>

        <RecentActivity data={data} onNavigate={onNavigate} />

        <section className="iq-dashboard-panel iq-goals-panel">
          <div className="iq-panel-heading">
            <div>
              <p className="iq-eyebrow">KEEPING YOUR PROMISES</p>
              <h2>Goals in progress</h2>
            </div>
            <button className="iq-icon-link" type="button" aria-label="Open goals" onClick={() => onNavigate('Goals & Challenges')}><ChevronRight size={18} /></button>
          </div>
          {goals.length ? (
            <div className="iq-goal-list">
              {goals.map((goal) => (
                <button key={goal.id} type="button" className="iq-goal-item" onClick={() => onNavigate('Goals & Challenges')}>
                  <span className="iq-goal-icon"><Target size={17} /></span>
                  <span className="iq-goal-copy"><strong>{goal.title}</strong><small>{goal.category} · {goal.completed} of {goal.target} completed</small><span className="iq-progress-track"><span style={{ width: `${goal.progress}%` }} /></span></span>
                  <b>{goal.progress}%</b>
                </button>
              ))}
            </div>
          ) : (
            <div className="iq-goal-empty"><p>No goals yet. Start with one small promise.</p><button className="iq-text-link" type="button" onClick={() => onNavigate('Goals & Challenges')}>View goals <ChevronRight size={16} /></button></div>
          )}
          {currentTracker && <p className="iq-tracker-note"><span /> Tracked today: <strong>{currentTracker.name}</strong></p>}
        </section>
      </div>
    </div>
  )
}