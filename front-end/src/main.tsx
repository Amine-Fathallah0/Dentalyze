import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/ibm-plex-sans'
import './styles.css'
import './styles/animations.css'
import { ToastProvider } from './components/ui/Toast'
import { AuthProvider } from './context'
import { ThemeProvider } from 'next-themes'
import ThemeSync from './components/ui/ThemeSync'
import App from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider attribute="class" defaultTheme="dark" enableSystem disableTransitionOnChange>
      <ThemeSync />
      <AuthProvider>
        <ToastProvider>
          <App />
        </ToastProvider>
      </AuthProvider>
    </ThemeProvider>
  </StrictMode>,
)
