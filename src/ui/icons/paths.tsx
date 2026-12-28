import type { ReactNode } from 'react';

/**
 * The icon set: drawn on a 24×24 grid in one style. Shapes are stroked in the current colour;
 * class "f" fills with the icon's tint, "k" fills solid with the current colour.
 */
export const ICON_PATHS = {
  // ---------------------------------------------------------------- resources
  wood: (
    <>
      <rect className="f" x="2.5" y="13" width="15" height="6" rx="3" />
      <circle className="f" cx="17.5" cy="16" r="3" />
      <circle cx="17.5" cy="16" r="1" />
      <rect className="f" x="6.5" y="6" width="13" height="6" rx="3" />
      <circle className="f" cx="19.5" cy="9" r="3" />
      <circle cx="19.5" cy="9" r="1" />
      <path d="M6 16h5M9 9h4" />
    </>
  ),
  clay: (
    <>
      <rect className="f" x="2.5" y="14" width="9" height="5" rx="1" />
      <rect className="f" x="12.5" y="14" width="9" height="5" rx="1" />
      <rect className="f" x="7.5" y="8" width="9" height="5" rx="1" />
      <path d="M10 5.5c1-1.5 3-1.5 4 0" />
    </>
  ),
  iron: (
    <>
      <path className="f" d="M3 18l3-7h12l3 7z" />
      <path d="M6 11l1.5 3.5h9L18 11M7.5 14.5L6 18M16.5 14.5L18 18" />
      <path d="M9 7l1-2M12 6.5V4M15 7l-1-2" />
    </>
  ),
  grain: (
    <>
      <path d="M12 21V8M12 21l-4-6M12 21l4-6" />
      <ellipse className="f" cx="12" cy="6" rx="1.8" ry="3" />
      <ellipse className="f" cx="9.2" cy="10" rx="1.6" ry="2.6" transform="rotate(-30 9.2 10)" />
      <ellipse className="f" cx="14.8" cy="10" rx="1.6" ry="2.6" transform="rotate(30 14.8 10)" />
      <ellipse className="f" cx="8" cy="14" rx="1.5" ry="2.4" transform="rotate(-40 8 14)" />
      <ellipse className="f" cx="16" cy="14" rx="1.5" ry="2.4" transform="rotate(40 16 14)" />
    </>
  ),

  // ---------------------------------------------------------------- units
  spear: (
    <>
      <path d="M5 21L19 4" />
      <path className="f" d="M19 4l1.8-1.2-.6 3.6-2.4.6z" />
      <path d="M8.5 16.8l-2.2-1.8" />
      <circle className="f" cx="7.5" cy="9" r="4.5" />
      <circle className="k" cx="7.5" cy="9" r="1" />
    </>
  ),
  sword: (
    <>
      <path className="f" d="M12 2.5l2 3V15h-4V5.5z" />
      <path d="M7 15h10M12 15v4" />
      <circle className="f" cx="12" cy="20.5" r="1.5" />
    </>
  ),
  axe: (
    <>
      <path d="M6 21L15.5 6.5" />
      <path className="f" d="M13 5c2-2.5 6-2.5 7.5-1-1 1.5-1 5 1 7.5-3 .5-6-1-7.8-3.2z" />
    </>
  ),
  archer: (
    <>
      <path className="f" d="M7 3c7 3 7 15 0 18 2-5 2-13 0-18z" />
      <path d="M7 3v18" />
      <path d="M4 12h15" />
      <path className="f" d="M19 12l-3-2v4z" />
      <path d="M5.5 10.5L4 12l1.5 1.5" />
    </>
  ),
  scout: (
    <>
      <path className="f" d="M2.5 12S6 6 12 6s9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z" />
      <circle cx="12" cy="12" r="3" />
      <circle className="k" cx="12" cy="12" r="1.2" />
    </>
  ),
  lightCav: (
    <>
      <path className="f" d="M8 21c0-4 1-6 0-8-1.5-1-3-2-3-4 0-3 4-6 8-6 2 0 3 1 3.5 2l3 3.5-1.5 2-3-1c-1 2-1 4 1 6.5V21z" />
      <circle className="k" cx="12" cy="7.5" r=".9" />
      <path d="M13 3.5l1-2M8 4l1.5 2" />
    </>
  ),
  mountedArcher: (
    <>
      <path className="f" d="M6 21c0-4 1-6 0-8-1.5-1-3-2-3-4 0-3 4-6 8-6 2 0 3 1 3.5 2l3 3.5-1.5 2-3-1c-1 2-1 4 1 6.5V21z" />
      <circle className="k" cx="10" cy="7.5" r=".9" />
      <path d="M17 11c3 1.5 3 7.5 0 9M17 11v9" />
    </>
  ),
  heavyCav: (
    <>
      <path className="f" d="M5 10c0-4.5 3-7 7-7s7 2.5 7 7v9H5z" />
      <path d="M5 12h14M12 3v9" />
      <path d="M8 15h1.5M14.5 15H16M8 17.5h1.5M14.5 17.5H16" />
    </>
  ),
  ram: (
    <>
      <path className="f" d="M3 11h14l3-2.5 1.5 1.5L20 13H3z" />
      <path d="M5 13v3M15 13v3M3 16h14" />
      <circle className="f" cx="6" cy="18.5" r="2" />
      <circle className="f" cx="14" cy="18.5" r="2" />
      <path d="M6 11L10 5h4l2 6" />
    </>
  ),
  catapult: (
    <>
      <path d="M3 17h16M5 17l4-6M15 17l-4-6M9 11h2" />
      <path d="M10 13L19 4" />
      <path className="f" d="M17 2.5a2.5 2.5 0 1 1 3.5 3.5z" />
      <circle className="f" cx="6" cy="19" r="2" />
      <circle className="f" cx="16" cy="19" r="2" />
    </>
  ),
  noble: (
    <>
      <path className="f" d="M6 4h11a2 2 0 0 1 2 2v12H8a2 2 0 0 1-2-2z" />
      <path d="M6 16a2 2 0 1 0 2 2M9.5 8h6M9.5 11h6M9.5 14h3" />
      <circle className="k" cx="16.5" cy="17" r="2.2" />
    </>
  ),
  warden: <path className="f" d="M12 2l8 3v6c0 5-3.4 9-8 11-4.6-2-8-6-8-11V5z" />,
  knight: <path className="f" d="M12 3c5 0 8 3.5 8 8v3l-5 1v6H9v-6l-5-1v-3c0-4.5 3-8 8-8z" />,
  wolf: (
    <>
      <path className="f" d="M4 3l4 5h8l4-5v9l-3 4-5 5-5-5-3-4z" />
      <circle className="k" cx="9" cy="11.5" r=".9" />
      <circle className="k" cx="15" cy="11.5" r=".9" />
      <path d="M10.5 16l1.5 1.5 1.5-1.5" />
    </>
  ),
  boar: (
    <>
      <path className="f" d="M4 9c0-3 3-5 8-5s8 2 8 5v4c0 4-3 7-8 7s-8-3-8-7z" />
      <ellipse className="f" cx="12" cy="15.5" rx="3.5" ry="2.5" />
      <circle className="k" cx="10.8" cy="15.5" r=".6" />
      <circle className="k" cx="13.2" cy="15.5" r=".6" />
      <path d="M7.5 15c-1.5 0-2.5-1.5-2.5-3M16.5 15c1.5 0 2.5-1.5 2.5-3" />
      <circle className="k" cx="9" cy="10" r=".8" />
      <circle className="k" cx="15" cy="10" r=".8" />
    </>
  ),
  bear: (
    <>
      <ellipse className="f" cx="12" cy="16" rx="5.5" ry="4.5" />
      <circle className="f" cx="6" cy="9" r="2" />
      <circle className="f" cx="10" cy="6" r="2" />
      <circle className="f" cx="14" cy="6" r="2" />
      <circle className="f" cx="18" cy="9" r="2" />
    </>
  ),

  // ---------------------------------------------------------------- buildings
  hall: (
    <>
      <path className="f" d="M2.5 12L12 4l9.5 8z" />
      <path className="f" d="M4.5 12h15v8h-15z" />
      <path className="f" d="M10 20v-4.5a2 2 0 0 1 4 0V20" />
      <path d="M12 4V1.5l3 1-3 1" />
    </>
  ),
  warehouse: (
    <>
      <path className="f" d="M3 10l9-6 9 6v10H3z" />
      <path className="f" d="M7 20v-7h10v7" />
      <path d="M7 13l10 7M17 13L7 20" />
    </>
  ),
  granary: (
    <>
      <path className="f" d="M5 10l7-7 7 7z" />
      <path className="f" d="M6 10h12v10H6z" />
      <path d="M6 13.5h12M6 17h12M12 20v-3" />
    </>
  ),
  market: (
    <>
      <path className="f" d="M3 9l2-5h14l2 5z" />
      <path d="M7 4l-1 5M12 4v5M17 4l1 5" />
      <path d="M3 9a2.2 2.2 0 0 0 4.5 0 2.2 2.2 0 0 0 4.5 0 2.2 2.2 0 0 0 4.5 0 2.2 2.2 0 0 0 4.5 0" />
      <path d="M5 11v9h14v-9M9 20v-5h6v5" />
    </>
  ),
  barracks: (
    <>
      <path className="f" d="M3 11h18v9H3z" />
      <path d="M3 11l3-3h12l3 3M10 20v-4h4v4" />
      <path d="M7 2l10 8M17 2L7 10" />
    </>
  ),
  stable: (
    <>
      <path className="f" d="M6 4c-2 3-2.5 9 0 15h3c-2-5-2-10 0-13h6c2 3 2 8 0 13h3c2.5-6 2-12 0-15z" />
      <circle className="k" cx="7.2" cy="8" r=".7" />
      <circle className="k" cx="16.8" cy="8" r=".7" />
      <circle className="k" cx="6.8" cy="13" r=".7" />
      <circle className="k" cx="17.2" cy="13" r=".7" />
    </>
  ),
  workshop: (
    <>
      <circle className="f" cx="15.5" cy="15.5" r="5" />
      <circle cx="15.5" cy="15.5" r="1.5" />
      <path d="M15.5 10.5v10M10.5 15.5h10" />
      <path d="M3 20L11 8" />
      <path className="f" d="M8.5 4l5 3.2-1.8 2.8-5-3.2z" />
    </>
  ),
  lodge: (
    <>
      <path className="f" d="M3 6c3-1.5 6-1.5 9 1 3-2.5 6-2.5 9-1v13c-3-1.5-6-1.5-9 1-3-2.5-6-2.5-9-1z" />
      <path d="M12 7v13" />
      <path d="M20 2l-6 8" />
    </>
  ),
  wall: (
    <>
      <path className="f" d="M3 8h3V5h3v3h6V5h3v3h3v13H3z" />
      <path d="M3 13h18M3 17h18M8 13v4M16 13v4M12 17v4M12 8v5" />
    </>
  ),
  watchtower: (
    <>
      <path className="f" d="M7 9h10l-1.5 12h-7z" />
      <path className="f" d="M6 6h12v3H6z" />
      <path d="M6 6V3.5M10 6V3.5M14 6V3.5M18 6V3.5M9 14h6M8.5 18h7" />
    </>
  ),
  smithy: (
    <>
      <path className="f" d="M3 9h13c0 2.5 2 3.5 5 3.5V14H17c-1 0-2 1-2 2v2H9v-2c0-1-1-2-2-2H5z" />
      <path d="M7 21h10M9 18v3M15 18v3" />
      <path d="M8 6l2-3M12 6l1-3" />
    </>
  ),
  cellar: (
    <>
      <path className="f" d="M3 10h18v10H3z" />
      <path className="f" d="M3 10c0-3.5 4-6 9-6s9 2.5 9 6" />
      <path d="M3 10h18" />
      <rect className="k" x="10.5" y="12" width="3" height="4" rx=".6" />
    </>
  ),

  // ---------------------------------------------------------------- stats
  attack: (
    <>
      <path className="f" d="M3.5 3.5l3.5.5 9 9-3 3-9-9z" />
      <path className="f" d="M20.5 3.5l-3.5.5-9 9 3 3 9-9z" />
      <path d="M12.5 18l5.5-5.5M11.5 18L6 12.5M16.5 16.5l3.5 3.5M7.5 16.5L4 20" />
    </>
  ),
  defense: <path className="f" d="M12 2.5l8 3v6c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10v-6z" />,
  defInf: (
    <>
      <path className="f" d="M12 2.5l8 3v6c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10v-6z" />
      <path d="M12 7v8M9.5 12.5h5" />
    </>
  ),
  defCav: (
    <>
      <path className="f" d="M12 2.5l8 3v6c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10v-6z" />
      <path d="M9 15c-1-2.5-1-5 0-7h6c1 2 1 4.5 0 7" />
    </>
  ),
  defArch: (
    <>
      <path className="f" d="M12 2.5l8 3v6c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10v-6z" />
      <path d="M8 15l8-8M16 7h-3M16 7v3" />
    </>
  ),
  speed: (
    <>
      <path className="f" d="M8 4h5l-1 7 5 2v5H6l2-4z" />
      <path d="M2 10h3M1.5 14h3M3 18h2" />
    </>
  ),
  carry: (
    <>
      <path className="f" d="M8 7c-3 2-4.5 6-4 10 .5 3 4 4 8 4s7.5-1 8-4c.5-4-1-8-4-10z" />
      <path d="M8 7c0-2 1-3.5 4-3.5S16 5 16 7M8 7h8" />
    </>
  ),
  population: (
    <>
      <circle className="f" cx="8" cy="8" r="3" />
      <path className="f" d="M2.5 20c0-4 2.5-6.5 5.5-6.5s5.5 2.5 5.5 6.5z" />
      <circle className="f" cx="16.5" cy="9" r="2.5" />
      <path d="M14.5 14c3.5-.8 7 1.2 7 6h-5" />
    </>
  ),
  loyalty: (
    <>
      <path d="M5 21V3" />
      <path className="f" d="M5 4h13l-3 4 3 4H5z" />
    </>
  ),
  morale: <path className="f" d="M12 2.5c1 4 6 5.5 6 11a6 6 0 0 1-12 0c0-3 1.5-4.5 2.5-5.5.5 2 1.5 3 2.5 3-.5-3 0-6 1-8.5z" />,
  hourglass: (
    <>
      <path d="M6 3h12M6 21h12" />
      <path className="f" d="M7 3c0 5 5 6 5 9s-5 4-5 9h10c0-5-5-6-5-9s5-4 5-9z" />
    </>
  ),

  // ---------------------------------------------------------------- seasons
  spring: (
    <>
      <path d="M12 21v-9" />
      <path className="f" d="M12 13c-5 0-7-3-7-7 4 0 7 2 7 7zM12 11c0-4 2.5-6 6.5-6 0 4-2.5 6-6.5 6z" />
    </>
  ),
  summer: (
    <>
      <circle className="f" cx="12" cy="12" r="4.5" />
      <path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1" />
    </>
  ),
  autumn: (
    <>
      <path className="f" d="M12 2.5l2 4 3.5-1-1 4 4 1.5-3.5 3 1.5 3.5-4.5-.5-2 4-2-4-4.5.5L7 14l-3.5-3 4-1.5-1-4 3.5 1z" />
      <path d="M12 22v-9" />
    </>
  ),
  winter: <path d="M12 2v20M3.3 7l17.4 10M3.3 17L20.7 7M9.5 3.5L12 6l2.5-2.5M9.5 20.5L12 18l2.5 2.5M3 10.5l3.2.9-.9 3.2M21 13.5l-3.2-.9.9-3.2M5.3 9.4L6.2 6.2M18.7 14.6l-.9 3.2" />,

  // ---------------------------------------------------------------- interface
  village: (
    <>
      <path className="f" d="M3 11l6-5 6 5v9H3z" />
      <path className="f" d="M13 9.5l4-3.5 4 3.5V20h-6" />
      <path d="M7 20v-4h4v4" />
    </>
  ),
  map: (
    <>
      <path className="f" d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z" />
      <path d="M9 4v14M15 6v14" />
      <path d="M5.5 12l2 1.5M11 10l2 2.5M17 9l1.5 2" />
    </>
  ),
  report: (
    <>
      <path className="f" d="M5 3h10l4 4v14H5z" />
      <path d="M15 3v4h4M8 11h8M8 14.5h8M8 18h5" />
    </>
  ),
  tribes: (
    <>
      <path d="M6 22V3" />
      <path className="f" d="M6 4h12v10l-6-2.5L6 14z" />
    </>
  ),
  hero: (
    <>
      <path className="f" d="M3 8l4.5 3.5L12 4l4.5 7.5L21 8l-2 11H5z" />
      <path d="M5 19h14" />
      <circle className="k" cx="12" cy="14" r="1.2" />
    </>
  ),
  chronicle: (
    <>
      <path className="f" d="M6 4h12a2 2 0 0 1 2 2v1h-3v11a2.5 2.5 0 0 1-2.5 2.5H6.5A2.5 2.5 0 0 1 4 18v-1h3V6a2 2 0 0 1-1-2z" />
      <path d="M17 7V6a2 2 0 0 0-4 0M9.5 9.5h4.5M9.5 12.5h4.5M9.5 15.5h3" />
    </>
  ),
  wiki: (
    <>
      <path className="f" d="M4 4.5c3-1 5.5-.5 8 1.5 2.5-2 5-2.5 8-1.5v14c-3-1-5.5-.5-8 1.5-2.5-2-5-2.5-8-1.5z" />
      <path d="M12 6v14" />
    </>
  ),
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  raid: (
    <>
      <path className="f" d="M8 9c-3 2-4 5-3.5 8.5.5 2.5 3.5 3.5 7.5 3.5s7-1 7.5-3.5c.5-3.5-.5-6.5-3.5-8.5z" />
      <path d="M8 9c0-1.5 1-3 4-3s4 1.5 4 3M8 9h8M12 2v6M9.5 5.5L12 8l2.5-2.5" />
    </>
  ),
  assault: (
    <>
      <path className="f" d="M12 2c1 4 6 5.5 6 11a6 6 0 0 1-12 0c0-3 1.5-4.5 2.5-5.5.5 2 1.5 3 2.5 3-.5-3 0-6 1-8.5z" />
      <path d="M10 22l2-5 2 5" />
    </>
  ),
  reinforce: (
    <>
      <path className="f" d="M12 2.5l8 3v6c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10v-6z" />
      <path d="M12 8v8M8 12h8" />
    </>
  ),
  trade: (
    <>
      <path d="M12 3v18M7 21h10M4 7h16" />
      <path className="f" d="M4 7l-2.5 6a2.5 2.5 0 0 0 5 0zM20 7l-2.5 6a2.5 2.5 0 0 0 5 0z" />
    </>
  ),
  relic: (
    <>
      <path className="f" d="M12 2l7 7-7 13L5 9z" />
      <path d="M5 9h14M9 9l3 13 3-13M9 9l3-7 3 7" />
    </>
  ),
  trophy: (
    <>
      <path className="f" d="M7 3h10v4c0 4-2 6-5 6s-5-2-5-6z" />
      <path d="M7 5H4c0 3 1.5 5 3.5 5M17 5h3c0 3-1.5 5-3.5 5M12 13v4M8 21h8M9 21c0-2 1-4 3-4s3 2 3 4" />
    </>
  ),
  day: (
    <>
      <circle className="f" cx="12" cy="12" r="4" />
      <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6L7 7M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4" />
    </>
  ),
  close: <path d="M6 6l12 12M18 6L6 18" />,
  edit: <path d="M4 20l1-4.5L16 4.5l3.5 3.5L8.5 19z M14 6.5l3.5 3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />,
  back: <path d="M15 5l-7 7 7 7" />,
  forward: <path d="M9 5l7 7-7 7" />,
  search: (
    <>
      <circle className="f" cx="10.5" cy="10.5" r="6.5" />
      <path d="M15.5 15.5L21 21" />
    </>
  ),
  info: (
    <>
      <circle className="f" cx="12" cy="12" r="9" />
      <path d="M12 11v6" />
      <circle className="k" cx="12" cy="7.5" r="1.1" />
    </>
  ),
  lock: (
    <>
      <rect className="f" x="5" y="10" width="14" height="11" rx="2" />
      <path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  check: <path d="M4.5 12.5l5 5L20 7" />,
  warning: (
    <>
      <path className="f" d="M12 3l10 18H2z" />
      <path d="M12 10v5" />
      <circle className="k" cx="12" cy="18" r="1" />
    </>
  ),
  endTurn: (
    <>
      <path d="M6 3h12M6 21h12" />
      <path className="f" d="M7 3c0 5 5 6 5 9s-5 4-5 9h10c0-5-5-6-5-9s5-4 5-9z" />
    </>
  ),
  research: (
    <>
      <circle className="f" cx="12" cy="12" r="9" />
      <path d="M12 17V7.5M8 11l4-4 4 4M8.5 17h7" />
    </>
  ),

  // ---------------------------------------------------------------- plans and doctrines
  frontal: (
    <>
      <path className="f" d="M12 3l7 8h-4v10H9V11H5z" />
    </>
  ),
  flank: (
    <>
      <path d="M5 21v-7a7 7 0 0 1 7-7h5" />
      <path className="f" d="M16 3l5 4-5 4z" />
      <rect className="f" x="3" y="3" width="6" height="5" rx="1" />
    </>
  ),
  moon: <path className="f" d="M15 3a9 9 0 1 0 6 13.5A7.5 7.5 0 0 1 15 3z" />,
  tent: (
    <>
      <path className="f" d="M2.5 20L12 4l9.5 16z" />
      <path d="M12 4v16M12 13l-3.5 7M12 4L10 2M12 4l2-2" />
    </>
  ),
  march: (
    <>
      <path d="M4 12h12" />
      <path className="f" d="M14 7l6 5-6 5z" />
      <path d="M4 7h5M4 17h5" />
    </>
  ),
  mask: (
    <>
      <path className="f" d="M3 6c3 1 6 1 9 0 3 1 6 1 9 0v4c0 6-4 10-9 10S3 16 3 10z" />
      <path d="M6.5 10.5c1-1 2.5-1 3.5 0M14 10.5c1-1 2.5-1 3.5 0M9 15.5c2 1.5 4 1.5 6 0" />
    </>
  ),
  tree: (
    <>
      <path className="f" d="M12 2.5l6 7.5h-2.5l4 5.5H4.5l4-5.5H6z" />
      <path d="M12 15.5V21M9 21h6" />
    </>
  ),
  crate: (
    <>
      <path className="f" d="M3 8l9-4 9 4v9l-9 4-9-4z" />
      <path d="M3 8l9 4 9-4M12 12v9" />
    </>
  ),

  // ---------------------------------------------------------------- traits
  gate: (
    <>
      <path className="f" d="M4 21V9a8 8 0 0 1 16 0v12z" />
      <path d="M8 21v-9M12 21V5M16 21v-9M4 13h16" />
    </>
  ),
  mug: (
    <>
      <path className="f" d="M5 7h10v12a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z" />
      <path d="M15 10h2.5a2 2 0 0 1 2 2v2a2 2 0 0 1-2 2H15M5 7c0-2 1.5-3 3-3 .5-1 2-1.5 3-1 1.5-.5 3.5.5 4 2.5.5 0 .5 1.5 0 1.5M8.5 11v6M11.5 11v6" />
    </>
  ),
  target: (
    <>
      <circle className="f" cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="5.5" />
      <circle className="k" cx="12" cy="12" r="2" />
    </>
  ),
  water: (
    <>
      <path className="f" d="M2 9c2.5-2 4.5-2 7 0s4.5 2 7 0 4.5-2 6 0v10H2z" />
      <path d="M2 14c2.5-2 4.5-2 7 0s4.5 2 7 0 4.5-2 6 0" />
    </>
  ),
  medal: (
    <>
      <path className="f" d="M7 2h4l2 6H9zM17 2h-4l-2 6h4z" />
      <circle className="f" cx="12" cy="15" r="6" />
      <path d="M12 12l1 2h2l-1.6 1.3.6 2.2-2-1.3-2 1.3.6-2.2L9 14h2z" />
    </>
  ),
  eye: (
    <>
      <path className="f" d="M2 12c2.5-4.5 6-7 10-7s7.5 2.5 10 7c-2.5 4.5-6 7-10 7s-7.5-2.5-10-7z" />
      <circle cx="12" cy="12" r="3.5" />
      <circle className="k" cx="12" cy="12" r="1.5" />
    </>
  ),
  rage: (
    <>
      <circle className="f" cx="12" cy="13" r="8.5" />
      <path d="M7.5 10l3 1.5M16.5 10l-3 1.5M8.5 17.5c2-1.5 5-1.5 7 0M5 3l2.5 3M19 3l-2.5 3" />
    </>
  ),
  spears: (
    <>
      <path d="M5 21L8 4M12 21V3M19 21L16 4" />
      <path className="f" d="M8 4l-.3-2.5L9.5 4.5zM12 3l-1-2h2zM16 4l.3-2.5L14.5 4.5z" />
      <path className="f" d="M3 15h18v3H3z" />
    </>
  ),
  rot: (
    <>
      <path className="f" d="M3 21V8l3-3 3 4 3-5 3 4 3-3 3 4v12z" />
      <path d="M7 12v4M11 11l1 4M16 12l-1 5" />
    </>
  ),

  // ---------------------------------------------------------------- relics, peoples, natures
  crown: (
    <>
      <path className="f" d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z" />
      <path d="M5 16h14" />
      <circle className="k" cx="12" cy="5" r="1.1" />
    </>
  ),
  horn: (
    <>
      <path className="f" d="M3 15c6 0 11-3 15-10l3 2c-2 7-7 13-15 13a3 3 0 0 1-3-5z" />
      <path d="M8 15.5l1 4M12 14l1.6 4.2" />
    </>
  ),
  seal: (
    <>
      <circle className="f" cx="12" cy="13" r="8" />
      <path d="M12 8.5l1.3 2.7 3 .4-2.2 2 .6 3-2.7-1.5-2.7 1.5.6-3-2.2-2 3-.4z" />
      <path d="M9 3h6l-1 2h-4z" />
    </>
  ),
  loom: (
    <>
      <path className="f" d="M4 4h16v4H4z" />
      <path d="M6 8v13M18 8v13M9 8v9M12 8v9M15 8v9M5 17h14" />
    </>
  ),
  throne: (
    <>
      <path className="f" d="M6 2.5h12V13H6z" />
      <path className="f" d="M4 13h16v3H4z" />
      <path d="M6 16v5M18 16v5M9 6h6M9 9h6" />
    </>
  ),
  ship: (
    <>
      <path className="f" d="M2 14h20l-3 6H6z" />
      <path className="f" d="M12 3v9H6z" />
      <path d="M12 3v11M20.5 14c.5-2 0-3.5-1.5-4M2.5 14c-.5-2 0-3.5 1.5-4" />
    </>
  ),
  fleur: (
    <>
      <path className="f" d="M12 2c2.5 3 2.5 7 0 11-2.5-4-2.5-8 0-11z" />
      <path className="f" d="M11 13c-1-4-5-6-7.5-4 0 3 3 4 5 3M13 13c1-4 5-6 7.5-4 0 3-3 4-5 3" />
      <path d="M7 14h10M12 14v7M9.5 21c0-2 1-3.5 2.5-3.5s2.5 1.5 2.5 3.5" />
    </>
  ),
  knot: (
    <>
      <circle className="f" cx="12" cy="7.5" r="4.5" />
      <circle className="f" cx="7.5" cy="15" r="4.5" />
      <circle className="f" cx="16.5" cy="15" r="4.5" />
      <circle cx="12" cy="12.5" r="2" />
    </>
  ),
  fire: (
    <>
      <path className="f" d="M12 2c4 4 7 7 7 12a7 7 0 0 1-14 0c0-3 1.5-5 3-6.5 0 2 1 3.5 2.5 3.5C10 8 10 5 12 2z" />
      <path d="M12 21a3 3 0 0 1-3-3c0-2 3-4 3-4s3 2 3 4a3 3 0 0 1-3 3z" />
    </>
  ),
  fox: (
    <>
      <path className="f" d="M3 3l5 5h8l5-5-1 9-8 9-8-9z" />
      <path d="M8 12l1.5 1M16 12l-1.5 1M10.5 17h3l-1.5 1.5z" />
    </>
  ),
  trap: (
    <>
      <path className="f" d="M3 17h18v3H3z" />
      <path d="M4 17l2-8 2 8M8 17l2-8 2 8M12 17l2-8 2 8M16 17l2-8 2 8" />
    </>
  ),
  smoke: (
    <>
      <path className="f" d="M5 18a3.5 3.5 0 0 1 .5-7 5 5 0 0 1 9.5-1.5A4 4 0 0 1 19 18z" />
      <path d="M8 21h8M10 6c0-1.5 1-2 2-3" />
    </>
  ),
  globe: (
    <>
      <circle className="f" cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" />
    </>
  ),
  sprout: (
    <>
      <path d="M12 21v-9" />
      <path className="f" d="M12 12C12 7 9 4.5 4 4.5 4 9.5 7 12 12 12zM12 10c0-3.5 2.5-6 7-6 0 4-2.5 6-7 6z" />
      <path d="M7 21h10" />
    </>
  ),
  banner: (
    <>
      <path d="M5 21V3" />
      <path className="f" d="M5 4h14l-3 4.5 3 4.5H5z" />
    </>
  ),
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof ICON_PATHS;
