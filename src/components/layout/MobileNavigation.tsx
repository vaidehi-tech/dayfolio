import { MoreHorizontal, Sprout, X } from 'lucide-react'
import { useState } from 'react'
import type { AppView } from '../../types/index'
import { MOBILE_PRIMARY_NAVIGATION, PROGRESS_NAVIGATION, SETTINGS_NAVIGATION } from './navigation'

interface MobileNavigationProps {
  activeView: AppView
  onNavigate: (view: AppView) => void
}

const moreItems = [...PROGRESS_NAVIGATION, SETTINGS_NAVIGATION]

export default function MobileNavigation({ activeView, onNavigate }: MobileNavigationProps) {
  const [moreOpen, setMoreOpen] = useState(false)
  const moreIsActive = moreItems.some((item) => item.view === activeView)

  const navigate = (view: AppView) => {
    onNavigate(view)
    setMoreOpen(false)
  }

  return (
    <>
      {moreOpen && <button className="iq-mobile-dismiss" type="button" aria-label="Close navigation menu" onClick={() => setMoreOpen(false)} />}
      {moreOpen && (
        <nav className="iq-mobile-more-menu" aria-label="More pages">
          {moreItems.map(({ view, label, icon: Icon }) => (
            <button key={view} type="button" className={activeView === view ? 'active' : ''} onClick={() => navigate(view)}>
              <Icon size={18} />
              <span>{label}</span>
            </button>
          ))}
        </nav>
      )}
      <nav className="mobile-nav iq-mobile-nav" aria-label="Mobile navigation">
        {MOBILE_PRIMARY_NAVIGATION.map(({ view, label, icon: Icon }) => (
          <button
            key={view}
            type="button"
            className={`iq-mobile-nav-item${activeView === view ? ' active' : ''}`}
            aria-current={activeView === view ? 'page' : undefined}
            onClick={() => navigate(view)}
          >
            <Icon size={19} strokeWidth={1.8} />
            <span>{label}</span>
          </button>
        ))}
        <button
          type="button"
          className={`iq-mobile-nav-item${moreIsActive ? ' active' : ''}`}
          aria-expanded={moreOpen}
          aria-label={moreOpen ? 'Close more navigation' : 'More pages'}
          onClick={() => setMoreOpen((open) => !open)}
        >
          {moreOpen ? <X size={19} /> : moreIsActive ? <Sprout size={19} /> : <MoreHorizontal size={19} />}
          <span>More</span>
        </button>
      </nav>
    </>
  )
}