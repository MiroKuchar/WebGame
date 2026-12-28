import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { startEngine } from './engine/core'
import engine from './engine/engine.wasm?url'

const root = createRoot(document.getElementById('root')!)

// The screens may ask the engine for numbers as soon as they load, so they are loaded once it runs.
startEngine(fetch(engine))
  .then(() => import('./App.tsx'))
  .then(
    ({ default: App }) => root.render(
      <StrictMode>
        <App />
      </StrictMode>,
    ),
    (e: unknown) => root.render(<p className="no-engine">The game could not start: {e instanceof Error ? e.message : String(e)}. Reload the page to try again.</p>),
  )
