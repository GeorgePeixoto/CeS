// Simple stroke icons for the admin area (inline SVG markup: presentation attributes only,
// no style attribute, so the CSP stays untouched). Decorative: always aria-hidden.

const PATHS = {
  dashboard: '<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/>',
  activities: '<rect x="3" y="5" width="18" height="16" rx="1"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  instructors: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/>',
  enrollments: '<rect x="5" y="4" width="14" height="17" rx="1"/><path d="M9 4V2.5h6V4M9 13l2 2 4-4"/>',
  participants: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M16 4.5a3.5 3.5 0 0 1 0 7M18 14.3c2.1.8 3.5 2.8 3.5 5.7"/>',
  attendance: '<path d="M3 6l2 2 4-4M3 16l2 2 4-4M13 7h8M13 17h8"/>',
  reports: '<path d="M5 20V11M11 20V4M17 20v-7M2 20h20"/>',
  logout: '<path d="M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 17l5-5-5-5M15 12H3"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
};

/** SVG markup of a named icon (unknown names give an empty string). */
export function icon(name) {
  const paths = PATHS[name];
  if (!paths) return '';
  return `<svg class="icon" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2"
    stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths}</svg>`;
}
