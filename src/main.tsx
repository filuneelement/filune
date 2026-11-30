import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.tsx'
import PaidReading from './components/result/PaidReading'
import './style.css'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {/^\/paid-reading\/[A-Za-z0-9_-]{1,128}$/.test(window.location.pathname) ? <PaidReading /> : <App />}
  </React.StrictMode>,
)
