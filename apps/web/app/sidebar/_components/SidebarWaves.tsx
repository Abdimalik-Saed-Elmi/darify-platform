// Follows: docs/ui/dashboard-mockup.html, the .side .wave SVG (no catalogue row: the sidebar is chrome, not a screen)
// Two wave shapes at the foot of the sidebar. Markup, not an image; the paths are the mockup's own.
// The fills were two navy literals (#0A4777, #0C538B). Since the brand swap of 18 November 2026 they read
// tokens, so the waves cannot be left behind in the old brand a second time: --rail-wave-back and
// --rail-wave-front, which are the pill's two ends on our own rail and the two navies inside the client scope.
// docs/ui/platform-console.html, the mockup the swap follows, has a flat rail and NO waves: whether
// they stay at all is the owner's call and was not made here.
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
    <path d="M0 62c38-26 70 10 108-8s72-30 110-12v78H0V62Z" className="fill-[var(--rail-wave-back)]" fillOpacity=".55" />
    <path d="M0 86c42-22 66 8 104-6s74-24 114-6v46H0V86Z" className="fill-[var(--rail-wave-front)]" fillOpacity=".45" />
  </svg>
)

export default SidebarWaves
