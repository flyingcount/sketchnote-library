import type { StructureType } from "@/lib/generate-structure";

/** Small paper-layout sketch. Decorative only; the card text carries the meaning. */
export function StructureDiagram({ type }: { type: StructureType }) {
  return (
    <svg
      viewBox="0 0 120 48"
      width="120"
      height="48"
      className="mt-2 h-12 w-[7.5rem] shrink-0 text-ink"
      aria-hidden="true"
      data-testid="generate-structure-diagram"
    >
      {diagram(type)}
    </svg>
  );
}

function diagram(type: StructureType) {
  const stroke = { fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  switch (type) {
    case "sequence":
      return (
        <>
          <path d="M14 24h92" {...stroke} />
          {[18, 46, 74, 102].map((x, i) => (
            <g key={x}>
              <circle cx={x} cy="24" r="7" fill="#fff" stroke="currentColor" strokeWidth="1.6" />
              <text x={x} y="27" textAnchor="middle" fontSize="8" fill="currentColor">
                {i + 1}
              </text>
            </g>
          ))}
        </>
      );
    case "timeline":
      return (
        <>
          <path d="M10 28h100" {...stroke} />
          {[22, 46, 70, 94].map((x) => (
            <g key={x}>
              <path d={`M${x} 18v20`} {...stroke} />
              <circle cx={x} cy="28" r="3" fill="currentColor" />
            </g>
          ))}
        </>
      );
    case "journey":
      return (
        <>
          <path d="M12 38c18-2 16-18 34-18s16 16 34 16 18-18 28-22" {...stroke} />
          <circle cx="12" cy="38" r="3" fill="currentColor" />
          <circle cx="46" cy="20" r="3" fill="currentColor" />
          <circle cx="80" cy="36" r="3" fill="currentColor" />
          <circle cx="108" cy="14" r="3" fill="currentColor" />
        </>
      );
    case "growth":
      return <path d="M12 38h18V28h18V18h18V10h30" {...stroke} />;
    case "decline":
      return <path d="M12 10h18v10h18v10h18v8h30" {...stroke} />;
    case "development":
      return (
        <>
          <rect x="10" y="28" width="18" height="12" rx="2" {...stroke} />
          <rect x="36" y="22" width="22" height="18" rx="2" {...stroke} />
          <rect x="66" y="14" width="26" height="26" rx="2" {...stroke} />
          <path d="M28 34h8M58 31h8" {...stroke} />
        </>
      );
    case "cycle":
      return (
        <>
          <circle cx="60" cy="24" r="14" {...stroke} />
          <path d="M70 14l6 2-4 5" {...stroke} />
          <circle cx="60" cy="10" r="2.5" fill="currentColor" />
          <circle cx="74" cy="24" r="2.5" fill="currentColor" />
          <circle cx="60" cy="38" r="2.5" fill="currentColor" />
          <circle cx="46" cy="24" r="2.5" fill="currentColor" />
        </>
      );
    case "comparison":
      return (
        <>
          <rect x="12" y="8" width="40" height="32" rx="3" {...stroke} />
          <rect x="68" y="8" width="40" height="32" rx="3" {...stroke} />
          <path d="M52 24h16" {...stroke} />
        </>
      );
    case "cause_effect":
      return (
        <>
          <rect x="8" y="14" width="36" height="20" rx="3" {...stroke} />
          <rect x="76" y="14" width="36" height="20" rx="3" {...stroke} />
          <path d="M46 24h26M66 18l8 6-8 6" {...stroke} />
        </>
      );
    case "problem_solution":
      return (
        <>
          <rect x="8" y="8" width="40" height="14" rx="3" {...stroke} />
          <path d="M28 22v8h64v-6" {...stroke} />
          <rect x="72" y="26" width="40" height="14" rx="3" {...stroke} />
        </>
      );
    case "analysis":
      return (
        <>
          <circle cx="60" cy="24" r="8" {...stroke} />
          <path d="M52 20L28 10M68 20L92 10M52 28L28 38M68 28L92 38" {...stroke} />
        </>
      );
    case "hierarchy":
      return (
        <>
          <path d="M60 8L96 40H24Z" {...stroke} />
          <path d="M42 24h36M33 32h54" {...stroke} />
        </>
      );
    case "abstraction":
      return (
        <>
          <path d="M18 40h84L72 10H48Z" {...stroke} />
          <circle cx="60" cy="8" r="3" fill="currentColor" />
        </>
      );
    case "deduction":
      return (
        <>
          <path d="M48 8h24l30 30H18Z" {...stroke} />
          <circle cx="60" cy="42" r="3" fill="currentColor" />
        </>
      );
    case "radial":
    default:
      return (
        <>
          <circle cx="60" cy="24" r="7" {...stroke} />
          <path d="M60 17V8M67 24h16M60 31v9M53 24H36M66 18l12-8M54 18L42 10M66 30l12 8M54 30L42 38" {...stroke} />
        </>
      );
  }
}
