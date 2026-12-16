/** The Emberwild crest: a flame rising between two spears, inside a ring. Original artwork. */
export function Emblem({ size = 96 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden="true" className="emblem">
      <defs>
        <radialGradient id="ember-glow" cx="50%" cy="60%" r="55%">
          <stop offset="0%" stopColor="#f2b46b" stopOpacity="0.55" />
          <stop offset="100%" stopColor="#f2b46b" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="ember-flame" x1="0" y1="1" x2="0" y2="0">
          <stop offset="0%" stopColor="#b7411f" />
          <stop offset="55%" stopColor="#e0893a" />
          <stop offset="100%" stopColor="#ffd98f" />
        </linearGradient>
      </defs>
      <circle cx="50" cy="50" r="47" fill="url(#ember-glow)" />
      <circle cx="50" cy="50" r="44" fill="none" stroke="#8a6a45" strokeWidth="2.5" />
      <circle cx="50" cy="50" r="39" fill="none" stroke="#5a4630" strokeWidth="1" strokeDasharray="2 3" />
      {/* spears */}
      <g stroke="#c9b28c" strokeWidth="2.6" strokeLinecap="round">
        <line x1="24" y1="80" x2="70" y2="20" />
        <line x1="76" y1="80" x2="30" y2="20" />
      </g>
      <g fill="#e8d6b0">
        <path d="M70 20 l6 -8 l-2 10 z" />
        <path d="M30 20 l-6 -8 l2 10 z" />
      </g>
      {/* flame */}
      <path
        d="M50 82 C34 76 33 60 42 50 C42 58 46 61 48 61 C44 50 50 38 58 30 C56 42 66 48 64 62 C68 58 69 54 68 50 C76 62 68 78 50 82 Z"
        fill="url(#ember-flame)"
        stroke="#6b2a14"
        strokeWidth="1.2"
      />
      <path d="M50 78 C44 74 44 66 49 61 C50 66 53 67 55 66 C56 72 54 76 50 78 Z" fill="#ffe7b0" opacity="0.85" />
    </svg>
  );
}
