import { Button } from './components/Button'

export default function App() {
  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col items-center justify-center gap-6 p-8 text-center">
      <h1 className="text-4xl font-bold tracking-tight">App</h1>
      <p className="text-slate-500 dark:text-slate-400">React + Vite + TypeScript + Tailwind. Replace this screen.</p>
      <Button onClick={() => document.documentElement.classList.toggle('dark')}>Toggle theme</Button>
    </main>
  )
}
