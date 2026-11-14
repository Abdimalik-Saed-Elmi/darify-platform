// Follows: docs/ui/dashboard-mockup.html, the .side .wave SVG (no catalogue row: the sidebar is chrome, not a screen)
// Two wave shapes at the foot of the sidebar. Markup, not an image; paths and fills are the mockup's own.
import React from 'react'

const SidebarWaves = () => (
  <svg
    className="pointer-events-none absolute inset-x-0 bottom-[62px] opacity-50"
    viewBox="0 0 218 120"
    fill="none"
    preserveAspectRatio="none"
    width="100%"
    height="120"
    aria-hidden="true"
  >
    <path d="M0 62c38-26 70 10 108-8s72-30 110-12v78H0V62Z" fill="#0A4777" fillOpacity=".55" />
    <path d="M0 86c42-22 66 8 104-6s74-24 114-6v46H0V86Z" fill="#0C538B" fillOpacity=".45" />
  </svg>
)

export default SidebarWaves
