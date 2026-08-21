import { FC } from 'react'
import { AppShell } from './components/layout/AppShell'
import { useKeyboardShortcuts, useAutoSave } from './hooks'

const App: FC = () => {
  useKeyboardShortcuts()
  useAutoSave()
  return <AppShell />
}

export default App
