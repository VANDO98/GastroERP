import React from 'react';

export type SodaIconName =
  | 'cup'
  | 'blender'
  | 'fruit-fresh'
  | 'pulp-frozen'
  | 'bag'
  | 'coin'
  | 'table'
  | 'recipe'
  | 'bell'
  | 'milk'
  | 'ice'
  | 'sandwich'
  | 'spark';

export interface SodaIconProps {
  name: SodaIconName;
  size?: number;
  className?: string;
  title?: string;
}

const STROKE = 'rgba(35,30,22,0.88)';

/**
 * Ícono ilustrado estilo Colorfigures (28x28) para la Fuente de Soda.
 * Usa la variable CSS --brand para reflejar el color frutal activo.
 */
export const SodaIcon: React.FC<SodaIconProps> = ({
  name,
  size = 20,
  className = '',
  title
}) => {
  const renderArtwork = () => {
    switch (name) {
      case 'cup':
        return (
          <g stroke={STROKE} strokeWidth="1.4" strokeLinejoin="round" strokeLinecap="round">
            <path
              d="M8 10.5h12l-1.6 13.2a1.6 1.6 0 0 1-1.6 1.3h-5.6a1.6 1.6 0 0 1-1.6-1.3z"
              fill="var(--brand, #ef6a4c)"
            />
            <path
              d="M16.3 10.5H20l-1.6 13.2a1.6 1.6 0 0 1-1.6 1.3h-1.1z"
              fill="var(--brand-m, #cf5038)"
              stroke="none"
            />
            <path d="M8.7 15.5h10.6l-.5 4.4H9.2z" fill="#e6c289" />
            <path
              d="M6.8 8.3a1.5 1.5 0 0 1 1.5-1.5h11.4a1.5 1.5 0 0 1 1.5 1.5v2.2H6.8z"
              fill="#fffdf6"
            />
            <path d="M10 6.8l.8-2.3h6.4l.8 2.3" fill="#ebe6d9" />
            <path d="M16 4.5l1.8-2.6" strokeWidth="1.6" fill="none" />
          </g>
        );

      case 'blender':
        return (
          <g stroke={STROKE} strokeWidth="1.4" strokeLinejoin="round" strokeLinecap="round">
            <path d="M7.5 19.5h13l1 5a1 1 0 0 1-1 1h-13a1 1 0 0 1-1-1z" fill="var(--brand, #ef6a4c)" />
            <path d="M16 19.5h4.5l1 5a1 1 0 0 1-1 1H16z" fill="var(--brand-m, #cf5038)" stroke="none" />
            <path d="M8.5 7.5h11l-1.4 12h-8.2z" fill="#e4f2f4" />
            <path d="M9.3 12h9.4l-.6 7.5H9.9z" fill="#f4b829" />
            <path d="M19.2 9.5h2.3a1.5 1.5 0 0 1 1.5 1.5v3.5a1.5 1.5 0 0 1-1.5 1.5h-2.8" fill="none" />
            <path d="M7.8 5.5h12.4v2H7.8z" fill="#55504a" />
            <circle cx="14" cy="4" r="1.5" fill="#fffdf6" />
            <circle cx="14" cy="22.5" r="1.4" fill="#fffdf6" />
          </g>
        );

      case 'fruit-fresh':
        return (
          <g stroke={STROKE} strokeWidth="1.4" strokeLinejoin="round" strokeLinecap="round">
            <path
              d="M14 7.5c4.6 0 7.6 3.5 7.6 8.2 0 4.8-3.4 8.8-7.6 8.8s-7.6-4-7.6-8.8c0-4.7 3-8.2 7.6-8.2z"
              fill="#ef6a4c"
            />
            <path
              d="M14.5 7.6c4.1.4 7.1 3.7 7.1 8.1 0 4.6-3.1 8.4-7.1 8.7 2.4-2.8 3-11.2 0-16.8z"
              fill="#cf5038"
              stroke="none"
            />
            <path d="M14 7.5c-.5-2.6 1.2-4.3 3.6-4.4-.2 2.4-1.5 3.9-3.6 4.4z" fill="#43c25c" />
            <path d="M14 7.5c-2.2-.8-3.8-2.2-4-4.2 2.1.2 3.4 1.7 4 4.2z" fill="#71b693" />
            <circle cx="11.2" cy="14" r="0.7" fill="#fffdf6" stroke="none" />
            <circle cx="13.8" cy="17.5" r="0.7" fill="#fffdf6" stroke="none" />
            <circle cx="10.8" cy="19.5" r="0.7" fill="#fffdf6" stroke="none" />
          </g>
        );

      case 'pulp-frozen':
        return (
          <g stroke={STROKE} strokeWidth="1.4" strokeLinejoin="round" strokeLinecap="round">
            <rect x="6.5" y="7" width="15" height="17" rx="3" fill="#c4dfe4" />
            <rect x="8.2" y="13.5" width="11.6" height="8.5" rx="1.6" fill="#9c6ade" />
            <rect x="7.5" y="5" width="13" height="3" rx="1" fill="#fffdf6" />
            <path d="M14 9v6M11.4 10.5l5.2 3M16.6 10.5l-5.2 3" stroke="#fffdf6" strokeWidth="1.3" fill="none" />
          </g>
        );

      case 'bag':
        return (
          <g stroke={STROKE} strokeWidth="1.4" strokeLinejoin="round" strokeLinecap="round">
            <path d="M5.5 11h12v14h-12z" fill="#d9b47a" />
            <path d="M17.5 11l5-2.5v14L17.5 25z" fill="#b48a4f" />
            <path d="M5.5 11l5-2.5h12l-5 2.5z" fill="#ead2a4" />
            <path d="M9 14V10.5a2.5 2.5 0 0 1 5 0V14" fill="none" />
            <path d="M8.3 18.5h6.4" stroke="var(--brand, #ef6a4c)" strokeWidth="2.2" />
          </g>
        );

      case 'coin':
        return (
          <g stroke={STROKE} strokeWidth="1.4" strokeLinejoin="round" strokeLinecap="round">
            <ellipse cx="15.5" cy="14" rx="7.8" ry="8.6" fill="#c98d14" />
            <ellipse cx="13" cy="14" rx="7.8" ry="8.6" fill="#f2b431" />
            <ellipse cx="13" cy="14" rx="4.8" ry="5.6" fill="none" strokeWidth="1.1" />
            <path d="M13 10.8v6.4M11.3 12.4c.5-1 3.1-1 3.4.3-.1 1.4-3.2 1-3.3 2.4.1 1.1 2.7 1.3 3.4.2" strokeWidth="1.2" fill="none" />
          </g>
        );

      case 'table':
        return (
          <g stroke={STROKE} strokeWidth="1.4" strokeLinejoin="round" strokeLinecap="round">
            <ellipse cx="14" cy="12" rx="9.5" ry="4.5" fill="#d9a86c" />
            <path d="M4.5 12v2.4c0 2.5 4.2 4.5 9.5 4.5s9.5-2 9.5-4.5V12" fill="#bf8a4f" />
            <path d="M14 18.9v5.2M10 24.1h8" strokeWidth="2" fill="none" />
            <path d="M11.2 9.2h4l-.5 3.6h-3z" fill="var(--brand, #ef6a4c)" />
          </g>
        );

      case 'recipe':
        return (
          <g stroke={STROKE} strokeWidth="1.4" strokeLinejoin="round" strokeLinecap="round">
            <path d="M5.5 6.5h7.5c.8 0 1.5.7 1.5 1.5v15c0-.8-.7-1.5-1.5-1.5H5.5z" fill="#fffdf6" />
            <path d="M22.5 6.5H15c-.8 0-1.5.7-1.5 1.5v15c0-.8.7-1.5 1.5-1.5h7.5z" fill="#ebe6d9" />
            <path d="M8 10.5h3.8M8 14h3.8M16.2 10.5H20" stroke="var(--brand, #ef6a4c)" strokeWidth="1.6" fill="none" />
            <path d="M16.2 14H20M16.2 17.5H19" strokeWidth="1.2" fill="none" />
          </g>
        );

      case 'bell':
        return (
          <g stroke={STROKE} strokeWidth="1.4" strokeLinejoin="round" strokeLinecap="round">
            <circle cx="14" cy="23" r="2" fill="#7a7365" />
            <path d="M6.5 20c1.4-1.6 1.6-3.4 1.6-6.4a5.9 5.9 0 0 1 11.8 0c0 3 .2 4.8 1.6 6.4z" fill="#f2b431" />
            <path
              d="M15.5 8c2.5.7 4.4 2.8 4.4 5.6 0 3 .2 4.8 1.6 6.4h-4.2c-.8-2.4-.6-8.4-1.8-12z"
              fill="#d4951a"
              stroke="none"
            />
            <path d="M5.5 20h17M14 5.5V7.7" fill="none" />
          </g>
        );

      case 'milk':
        return (
          <g stroke={STROKE} strokeWidth="1.4" strokeLinejoin="round" strokeLinecap="round">
            <path d="M6.5 12h9v13h-9z" fill="#fffdf6" />
            <path d="M15.5 12l5-2.5v13l-5 2.5z" fill="#e0d9ca" />
            <path d="M6.5 12l4.5-6 4.5 6z" fill="#8fbbe3" />
            <path d="M11 6l5-2.5 4.5 6-5 2.5z" fill="#5c93c9" />
            <path d="M6.5 16.5h9v4.5h-9z" fill="#c9dcef" />
          </g>
        );

      case 'ice':
        return (
          <g stroke={STROKE} strokeWidth="1.4" strokeLinejoin="round" strokeLinecap="round">
            <path d="M7.5 7h13l-1.6 16.4a1.7 1.7 0 0 1-1.7 1.6h-6.4a1.7 1.7 0 0 1-1.7-1.6z" fill="#e6f1f8" />
            <path d="M8.2 13.5h11.6l-1 9.9a1.7 1.7 0 0 1-1.7 1.6h-6.2a1.7 1.7 0 0 1-1.7-1.6z" fill="var(--brand, #ef6a4c)" />
            <path d="M10 12.5l3-1.4 1.5 2.8-3 1.4zM14.5 11.5l3 .2-.3 3.2-3-.2z" fill="#fffdf6" />
            <path d="M16 7l2-4.5" strokeWidth="1.8" fill="none" />
          </g>
        );

      case 'sandwich':
        return (
          <g stroke={STROKE} strokeWidth="1.4" strokeLinejoin="round" strokeLinecap="round">
            <path d="M5 13c0-3.8 4-6.5 9-6.5s9 2.7 9 6.5z" fill="#e3a865" />
            <path d="M4.5 14.5c2 1.2 4-.8 6 .4s4-1.2 6 .2 4-1 7 .2" stroke="#43c25c" strokeWidth="2.2" fill="none" />
            <path d="M5.5 17.5h17v2.4a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" fill="#b9773c" />
            <path d="M6 15.8h16" stroke="var(--brand, #ef6a4c)" strokeWidth="1.6" />
          </g>
        );

      case 'spark':
        return (
          <g stroke={STROKE} strokeWidth="1.4" strokeLinejoin="round" strokeLinecap="round">
            <path
              d="M14 4l2.4 6.6L23 13l-6.6 2.4L14 22l-2.4-6.6L5 13l6.6-2.4z"
              fill="var(--brand, #f4b829)"
            />
            <circle cx="21.5" cy="6.5" r="1.4" fill="#fffdf6" />
          </g>
        );
    }
  };

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 28 28"
      fill="none"
      className={`inline-block shrink-0 overflow-visible ${className}`}
      aria-hidden={title ? undefined : true}
      role={title ? 'img' : undefined}
    >
      {title ? <title>{title}</title> : null}
      {renderArtwork()}
    </svg>
  );
};
