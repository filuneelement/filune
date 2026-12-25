import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.tsx'
import { getSavedLocale } from './i18n'
import './style.css'

const PurchasedReading = React.lazy(() => import('./components/PurchasedReading'))
const purchaseId = /^\/paid-reading\/([A-Za-z0-9_-]{1,128})$/.exec(window.location.pathname)?.[1]
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {purchaseId ? <React.Suspense fallback={null}><PurchasedReading id={purchaseId} locale={getSavedLocale()} /></React.Suspense> : <App />}
  </React.StrictMode>,
)
