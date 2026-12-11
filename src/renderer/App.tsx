import { FC } from 'react'
import { AppShell } from './components/layout/AppShell'
import { useKeyboardShortcuts, useAutoSave, useJobFolder } from './hooks'

const App: FC = () => {
  useKeyboardShortcuts()
  useAutoSave()
  useJobFolder()
  return <AppShell />
}

export default App
