import { APP_CONFIG } from '../../config/appConfig';

interface BrandMarkProps {
  variant?: 'dark' | 'light';
}

export function BrandMark({ variant = 'dark' }: BrandMarkProps) {
  const isLight = variant === 'light';

  return (
    <span className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0">
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 40 40"
        fill="none"
        className="h-9 w-9 shrink-0"
        aria-hidden="true"
      >
        <rect
          width="40"
          height="40"
          rx="8"
          fill={isLight ? '#FFFFFF' : '#0B2545'}
        />
        <rect
          x="9"
          y="10"
          width="22"
          height="17"
          rx="3"
          stroke={isLight ? '#0B2545' : '#FFFFFF'}
          strokeWidth="2"
        />
        <line
          x1="9"
          y1="18"
          x2="31"
          y2="18"
          stroke={isLight ? '#1D4ED8' : '#93C5FD'}
          strokeWidth="1.75"
        />
        <circle cx="14" cy="23" r="1.5" fill={isLight ? '#0B2545' : '#FFFFFF'} />
        <circle cx="26" cy="23" r="1.5" fill={isLight ? '#0B2545' : '#FFFFFF'} />
        <line
          x1="13"
          y1="27"
          x2="13"
          y2="30"
          stroke={isLight ? '#0B2545' : '#FFFFFF'}
          strokeWidth="2"
          strokeLinecap="round"
        />
        <line
          x1="27"
          y1="27"
          x2="27"
          y2="30"
          stroke={isLight ? '#0B2545' : '#FFFFFF'}
          strokeWidth="2"
          strokeLinecap="round"
        />
        <line
          x1="15"
          y1="13.5"
          x2="25"
          y2="13.5"
          stroke={isLight ? '#1D4ED8' : '#93C5FD'}
          strokeWidth="1.75"
          strokeLinecap="round"
        />
      </svg>
      <span
        className={`font-display text-lg font-bold tracking-tight whitespace-nowrap ${
          isLight ? 'text-white' : 'text-navy-900'
        }`}
      >
        {APP_CONFIG.appName}
      </span>
    </span>
  );
}
