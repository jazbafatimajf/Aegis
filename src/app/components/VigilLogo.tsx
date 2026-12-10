interface VigilLogoProps {
  className?: string;
  withTicks?: boolean;
  animatedPupil?: boolean;
}

export function VigilLogo({
  className = 'w-9 h-9 sm:w-10 sm:h-10 shrink-0',
  withTicks = true,
  animatedPupil = true,
}: VigilLogoProps) {
  return (
    <svg
      className={className}
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="VIGIL Geometric Shutter-Eye Emblem"
    >
      {/* 6 Outer Angled Teal Shutter Blades */}
      <polygon points="48,7 16,22 25,41" fill="#57B8A6" />
      <polygon points="52,8 85,33 38,32" fill="#57B8A6" />
      <polygon points="86,36 78,76 62,35" fill="#57B8A6" />
      <polygon points="75,78 39,92 60,57" fill="#57B8A6" />
      <polygon points="36,91 10,63 53,66" fill="#57B8A6" />
      <polygon points="10,60 18,25 32,62" fill="#57B8A6" />

      {/* Inner Teal Hexagonal Iris */}
      <polygon
        points="50,31 66.5,40.5 66.5,59.5 50,69 33.5,59.5 33.5,40.5"
        fill="#57B8A6"
        fillOpacity="0.88"
      />

      {/* Subtle Radial Iris Ticks */}
      {withTicks && (
        <g stroke="#183A63" strokeOpacity="0.32" strokeWidth="1.2" strokeLinecap="round">
          <line x1="50" y1="33" x2="50" y2="39" />
          <line x1="58.5" y1="35.3" x2="55.5" y2="40.5" />
          <line x1="64.7" y1="41.5" x2="59.5" y2="44.5" />
          <line x1="67" y1="50" x2="61" y2="50" />
          <line x1="64.7" y1="58.5" x2="59.5" y2="55.5" />
          <line x1="58.5" y1="64.7" x2="55.5" y2="59.5" />
          <line x1="50" y1="67" x2="50" y2="61" />
          <line x1="41.5" y1="64.7" x2="44.5" y2="59.5" />
          <line x1="35.3" y1="58.5" x2="40.5" y2="55.5" />
          <line x1="33" y1="50" x2="39" y2="50" />
          <line x1="35.3" y1="41.5" x2="40.5" y2="44.5" />
          <line x1="41.5" y1="35.3" x2="44.5" y2="40.5" />
        </g>
      )}

      {/* Deep Navy Circular Pupil */}
      <circle
        className={animatedPupil ? 'logo-pupil' : undefined}
        cx="50"
        cy="50"
        r="7.5"
        fill="#183A63"
      />

      {/* Crisp White Specular Highlight on Upper-Right Iris */}
      <circle cx="59.5" cy="40.5" r="3.8" fill="#FFFFFF" />
    </svg>
  );
}
