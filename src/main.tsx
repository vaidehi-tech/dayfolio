import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './Dayfolio.tsx'
import { initializeAppData } from './services/appDataAdapter.ts'

const initialData = initializeAppData()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App initialData={initialData} />
  </StrictMode>,
)
