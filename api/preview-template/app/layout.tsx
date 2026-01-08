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
    <html lang="en">
      <body>
        <ErrorReporter />
        <ErrorBoundary>
          {children}
        </ErrorBoundary>
      </body>
    </html>
  )
}

