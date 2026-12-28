import type { ReactNode } from 'react'

interface PageHeaderProps {
  eyebrow?: string
  title: string
  description?: string
  actions?: ReactNode
  className?: string
}

export default function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  className = '',
}: PageHeaderProps) {
  return (
    <header className={`iq-page-header ${className}`.trim()}>
      <div className="iq-page-header-copy">
        {eyebrow && <p className="iq-eyebrow">{eyebrow}</p>}
        <h1>{title}</h1>
        {description && <p className="iq-page-description">{description}</p>}
      </div>
      {actions && <div className="iq-page-actions">{actions}</div>}
    </header>
  )
}