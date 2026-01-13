import './globals.css'
import { ErrorBoundary } from '@/components/error-boundary'
import { ErrorReporter } from '@/components/error-reporter'

export const metadata = {
  title: 'Preview',
  description: 'Generated preview',
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en" className="dark">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
      </head>
      <body className="min-h-screen bg-background text-foreground font-sans antialiased">
        <ErrorReporter />
        <ErrorBoundary>
          <main className="relative">
            {children}
          </main>
        </ErrorBoundary>
      </body>
    </html>
  )
}
