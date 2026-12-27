import React from 'react';

export const Astrolabe: React.FC<{ size?: number; className?: string }> = ({ size = 340, className = '' }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 340 340"
    className={`pointer-events-none select-none ${className}`}
    aria-hidden="true"
  >
    <circle cx="170" cy="170" r="162" fill="none" stroke="#c9a45b" strokeWidth="0.9" opacity="0.32" />
    <circle cx="170" cy="170" r="150" fill="none" stroke="#c9a45b" strokeWidth="0.6" strokeDasharray="2 6" opacity="0.35" />
    <circle cx="170" cy="170" r="120" fill="none" stroke="#c9a45b" strokeWidth="0.8" opacity="0.28" />
    <circle cx="170" cy="170" r="84" fill="none" stroke="#c9a45b" strokeWidth="0.7" opacity="0.24" />
    {Array.from({ length: 24 }).map((_, i) => (
      <g key={i} transform={`rotate(${i * 15} 170 170)`}>
        <line x1="170" y1="10" x2="170" y2="24" stroke="#d4af61" strokeWidth={i % 2 === 0 ? 1.4 : 0.8} opacity="0.45" />
        {i % 3 === 0 && (
          <circle cx="170" cy="32" r="2.2" fill="#d4af61" opacity="0.45" />
        )}
      </g>
    ))}
    {Array.from({ length: 12 }).map((_, i) => (
      <line key={i} x1="170" y1="50" x2="170" y2="290" transform={`rotate(${i * 15} 170 170)`} stroke="#c9a45b" strokeWidth="0.45" opacity="0.16" />
    ))}
  </svg>
);
