/** Inline SVG icons (Assignment 007A). Generic shapes; no provider trademarks. */
import type { ReactElement } from 'react';
import type { ApiProviderId } from '../../src/server/api-types.ts';

type P = { size?: number; className?: string };
const svg = (size: number, className: string | undefined, children: ReactElement | ReactElement[], sw = 1.8): ReactElement => (
  <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    {children}
  </svg>
);

export const Logo = ({ size = 30, className }: P) => (
  <svg className={className} width={size} height={size} viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinejoin="round" aria-hidden="true">
    <path d="M7 4h9.5a6 6 0 0 1 0 12H7zM7 16h10.5a6 6 0 0 1 0 12H7zM7 4v24M11.5 4v24" />
  </svg>
);
export const Plus = ({ size = 18, className }: P) => svg(size, className, <path d="M12 5v14M5 12h14" />, 2);
export const Hash = ({ size = 16, className }: P) => svg(size, className, <path d="M5 9h14M4 15h14M10 3 8 21M16 3l-2 18" />);
export const Send = ({ size = 18, className }: P) => svg(size, className, <path d="M4 12 20 4l-5 16-3-7z M12 13l8-9" />, 2);
export const Pause = ({ size = 16, className }: P) => svg(size, className, [<path key="a" d="M8 5v14" />, <path key="b" d="M16 5v14" />], 2.6);
export const Play = ({ size = 16, className }: P) => svg(size, className, <path d="M7 5v14l12-7z" fill="currentColor" />);
export const Stop = ({ size = 16, className }: P) => svg(size, className, <rect x="6" y="6" width="12" height="12" rx="1.5" fill="currentColor" />);
export const Check = ({ size = 14, className }: P) => svg(size, className, <path d="m5 12 4.5 4.5L19 7" />, 2.6);
export const Cross = ({ size = 14, className }: P) => svg(size, className, <path d="M6 6l12 12M18 6 6 18" />, 2.4);
export const ChevronsRight = ({ size = 18, className }: P) => svg(size, className, <path d="m6 7 5 5-5 5M13 7l5 5-5 5" />);
export const ChevronsLeft = ({ size = 18, className }: P) => svg(size, className, <path d="m18 7-5 5 5 5M11 7l-5 5 5 5" />);
export const Menu = ({ size = 18, className }: P) => svg(size, className, <path d="M4 7h16M4 12h16M4 17h16" />);
export const More = ({ size = 16, className }: P) => svg(size, className, [<circle key="a" cx="5" cy="12" r="1.2" fill="currentColor" />, <circle key="b" cx="12" cy="12" r="1.2" fill="currentColor" />, <circle key="c" cx="19" cy="12" r="1.2" fill="currentColor" />]);
export const Doc = ({ size = 18, className }: P) => svg(size, className, <path d="M7 3h7l4 4v14H7zM14 3v4h4M10 12h5M10 16h5" />);
export const Bubble = ({ size = 18, className }: P) => svg(size, className, <path d="M4 5h16v11H9l-5 4z" />);
export const Folder = ({ size = 18, className }: P) => svg(size, className, <path d="M3 6h6l2 2h10v11H3z" />);
export const Copy = ({ size = 14, className }: P) => svg(size, className, [<rect key="a" x="8" y="8" width="12" height="12" rx="2" />, <path key="b" d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3" />]);
export const ArrowDown = ({ size = 14, className }: P) => svg(size, className, <path d="M12 5v14M6 13l6 6 6-6" />, 2);
export const Alert = ({ size = 16, className }: P) => svg(size, className, [<path key="a" d="M12 3 2 20h20z" />, <path key="b" d="M12 10v4M12 17v.5" />]);

/** Speaker marks echo the mockup: a cube, stacked layers and peaks. */
export const ProviderMark = ({ provider, size = 34 }: { provider: ApiProviderId; size?: number }) => {
  if (provider === 'codex') return svg(size, 'mark mark-codex', [<path key="a" d="M12 2.8 20 7.4v9.2L12 21.2 4 16.6V7.4z" />, <path key="b" d="M4 7.4 12 12l8-4.6M12 12v9.2" />], 1.6);
  if (provider === 'claude') return svg(size, 'mark mark-claude', [<path key="a" d="M12 3 21 8l-9 5-9-5z" />, <path key="b" d="m3 12 9 5 9-5" />, <path key="c" d="m3 16 9 5 9-5" />], 1.6);
  return svg(size, 'mark mark-grok', [<path key="a" d="M2.5 19 9 8l4 6.5 2.5-3.8L21.5 19z" />, <path key="b" d="M6 19l4.3-6.8" />], 1.6);
};
