'use client';

import { useTheme } from "next-themes"
import { Toaster as Sonner, ToasterProps } from "sonner"

const Toaster = ({ ...props }: ToasterProps) => {
  const { theme = "system" } = useTheme()
  // Field mode is a light, high-contrast theme: sonner only understands
  // light/dark/system, so map it instead of passing an unknown value.
  const sonnerTheme = theme === "field" ? "light" : (theme as ToasterProps["theme"])

  return (
    <Sonner
      theme={sonnerTheme}
      className="toaster group"
      // Clear the phone dock and the home indicator; toasts stay transient
      // and never sit on top of the primary navigation.
      offset={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 1rem)', right: '1rem' }}
      mobileOffset={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 5.5rem)', right: '0.75rem', left: '0.75rem' }}
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
        } as React.CSSProperties
      }
      {...props}
    />
  )
}

export { Toaster }
