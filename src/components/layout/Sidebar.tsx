import { Plus, Sprout } from 'lucide-react'
import type { AppView } from '../../types/index'
import {
  PRACTICE_NAVIGATION,
  PROGRESS_NAVIGATION,
  SETTINGS_NAVIGATION,
} from './navigation'

interface SidebarProps {
  activeView: AppView
  name: string
  points: number
  onNavigate: (view: AppView) => void
  onCheckIn: () => void
}

export default function Sidebar({ activeView, name, points, onNavigate, onCheckIn }: SidebarProps) {
  return (
    <aside className="sidebar iq-sidebar">
      <a className="iq-brand" href="#overview" onClick={(event) => {
        event.preventDefault()
        onNavigate('Overview')
      }} aria-label="InnerQuest overview">
        <span className="iq-brand-mark"><Sprout size={21} strokeWidth={1.8} /></span>
        <span className="iq-brand-copy">
          <strong>InnerQuest</strong>
          <small>Understand yourself. Grow every day.</small>
        </span>
      </a>

      <nav className="iq-sidebar-navigation" aria-label="Main navigation">
        <p className="iq-nav-heading">Your practice</p>
        {PRACTICE_NAVIGATION.map(({ view, label, icon: Icon }) => (
          <button
            key={view}
            type="button"
            className={`iq-nav-item${activeView === view ? ' active' : ''}`}
            aria-current={activeView === view ? 'page' : undefined}
            onClick={() => onNavigate(view)}
          >
            <Icon size={18} strokeWidth={1.8} />
            <span>{label}</span>
          </button>
        ))}

        <p className="iq-nav-heading iq-nav-heading-spaced">Your progress</p>
        {PROGRESS_NAVIGATION.map(({ view, label, icon: Icon }) => (
          <button
            key={view}
            type="button"
            className={`iq-nav-item${activeView === view ? ' active' : ''}`}
            aria-current={activeView === view ? 'page' : undefined}
            onClick={() => onNavigate(view)}
          >
            <Icon size={18} strokeWidth={1.8} />
            <span>{label}</span>
          </button>
        ))}
      </nav>

      <div className="iq-sidebar-footer">
        <button className="iq-checkin-button" type="button" onClick={onCheckIn}>
          <Plus size={17} />
          <span>Daily check-in</span>
        </button>
        <div className="iq-profile-row">
          <span className="iq-avatar" aria-hidden="true">{name.trim().charAt(0).toUpperCase() || 'U'}</span>
          <span className="iq-profile-copy">
            <strong>{name || 'Your profile'}</strong>
            <small>{points.toLocaleString()} growth points</small>
          </span>
          <button
            className={`iq-settings-button${activeView === SETTINGS_NAVIGATION.view ? ' active' : ''}`}
            type="button"
            aria-label="Open settings"
            aria-current={activeView === SETTINGS_NAVIGATION.view ? 'page' : undefined}
            onClick={() => onNavigate(SETTINGS_NAVIGATION.view)}
          >
            <SETTINGS_NAVIGATION.icon size={17} />
          </button>
        </div>
      </div>
    </aside>
  )
}