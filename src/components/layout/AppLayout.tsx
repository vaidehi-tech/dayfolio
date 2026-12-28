import type { ReactNode } from 'react'
import { Plus, Sprout } from 'lucide-react'
import type { AppView } from '../../types/index'
import MobileNavigation from './MobileNavigation'
import Sidebar from './Sidebar'
import './layout.css'

interface AppLayoutProps {
  activeView: AppView
  name: string
  points: number
  onNavigate: (view: AppView) => void
  onCheckIn: () => void
  children: ReactNode
}

export default function AppLayout({ activeView, name, points, onNavigate, onCheckIn, children }: AppLayoutProps) {
  return (
    <div className="app-shell iq-app-shell">
      <Sidebar
        activeView={activeView}
        name={name}
        points={points}
        onNavigate={onNavigate}
        onCheckIn={onCheckIn}
      />
      <main className="iq-main">
        <header className="topbar iq-mobile-topbar">
          <div className="iq-mobile-brand"><Sprout size={19} /><span>InnerQuest</span></div>
          <div className="iq-mobile-actions">
            <button className="iq-mobile-checkin" type="button" aria-label="Daily check-in" onClick={onCheckIn}>
              <Plus size={18} />
            </button>
            <span className="iq-mobile-points">{points.toLocaleString()} pts</span>
          </div>
        </header>
        <div className="iq-page">{children}</div>
      </main>
      <MobileNavigation activeView={activeView} onNavigate={onNavigate} />
    </div>
  )
}