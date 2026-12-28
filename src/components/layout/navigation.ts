import {
  BookOpen,
  Grid3X3,
  LayoutDashboard,
  Settings,
  SlidersHorizontal,
  Target,
  TrendingUp,
  Trophy,
  type LucideIcon,
} from 'lucide-react'
import type { AppView } from '../../types/index'

export interface NavigationItem {
  view: AppView
  label: string
  icon: LucideIcon
}

export const PRACTICE_NAVIGATION: NavigationItem[] = [
  { view: 'Overview', label: 'Overview', icon: LayoutDashboard },
  { view: 'Year in Pixels', label: 'Year in Pixels', icon: Grid3X3 },
  { view: 'My Trackers', label: 'Trackers', icon: SlidersHorizontal },
  { view: 'Goals & Challenges', label: 'Goals', icon: Target },
  { view: 'Daily Journal', label: 'Journal', icon: BookOpen },
]

export const PROGRESS_NAVIGATION: NavigationItem[] = [
  { view: 'My Achievements', label: 'Achievements', icon: Trophy },
  { view: 'Growth Insights', label: 'Insights', icon: TrendingUp },
]

export const SETTINGS_NAVIGATION: NavigationItem = {
  view: 'Settings',
  label: 'Settings',
  icon: Settings,
}

export const MOBILE_PRIMARY_NAVIGATION = PRACTICE_NAVIGATION