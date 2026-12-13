import { useId, type CSSProperties, type SVGProps } from "react";

import { cn } from "@/lib/utils";

/**
 * On hover of a `group` parent the mark takes a springy quarter turn while
 * its four petals open out a little and close again. The shape is
 * symmetric, so it comes to rest looking the same.
 */
export const LOGO_HOVER =
  "logo-hover transition-transform duration-700 ease-[cubic-bezier(0.34,1.56,0.64,1)] group-hover:rotate-90 motion-reduce:transition-none";

const PETALS = [
  { cx: 12, cy: 7.3, dx: 0, dy: -1 },
  { cx: 16.7, cy: 12, dx: 1, dy: 0 },
  { cx: 12, cy: 16.7, dx: 0, dy: 1 },
  { cx: 7.3, cy: 12, dx: -1, dy: 0 },
];

/**
 * The Clairo mark. It always sits next to words that say what it is for, so
 * screen readers skip it unless the caller gives it a label of its own.
 */
export function Logo({ className, ...props }: SVGProps<SVGSVGElement>) {
  const mask = `clairo-mark-${useId()}`;
  const named = Boolean(props["aria-label"]);

  return (
    <svg
      viewBox="0 0 24 24"
      role={named ? "img" : "presentation"}
      aria-hidden={named ? undefined : true}
      className={cn("size-6", className)}
      {...props}
    >
      <mask id={mask}>
        <rect width="24" height="24" fill="white" />
        <rect x="8.4" y="8.4" width="7.2" height="7.2" rx="2.4" fill="black" />
      </mask>
      {/* The mark stands on its corner, petals on the diagonals. */}
      <g transform="rotate(45 12 12)">
        <g fill="currentColor" mask={`url(#${mask})`}>
          {PETALS.map(({ cx, cy, dx, dy }, i) => (
            <circle
              key={i}
              cx={cx}
              cy={cy}
              r="5.4"
              className="logo-petal"
              style={{ "--dx": dx, "--dy": dy, "--i": i } as CSSProperties}
            />
          ))}
        </g>
      </g>
    </svg>
  );
}

/** Lays the 24 unit mark flat on an isometric floor, centred on the icon. */
const FLOOR =
  "translate(12 10.5) matrix(0.866 0.5 -0.866 0.5 0 0) scale(0.84) translate(-12 -12)";
/** How far below the top face each layer of the edge sits. */
const EDGE = [2.6, 2.1, 1.6, 1.1, 0.6];

/**
 * The mark as a small isometric token: the same four petals lying flat, with
 * a thin edge under them. The edge is the face drawn a few times lower down,
 * faded as one group so the overlaps don't darken. Under a `group/tab` parent
 * the top face lifts off its edge on hover.
 */
export function IsoLogo({ className, ...props }: SVGProps<SVGSVGElement>) {
  const mask = `clairo-iso-${useId()}`;

  const face = (
    <g transform="rotate(45 12 12)">
      <g fill="currentColor" mask={`url(#${mask})`}>
        {PETALS.map(({ cx, cy }, i) => (
          <circle key={i} cx={cx} cy={cy} r="5.4" />
        ))}
      </g>
    </g>
  );

  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden
      className={cn("size-6 overflow-visible", className)}
      {...props}
    >
      <mask id={mask}>
        <rect width="24" height="24" fill="white" />
        <rect x="8.4" y="8.4" width="7.2" height="7.2" rx="2.4" fill="black" />
      </mask>
      <g opacity="0.4">
        {EDGE.map((drop) => (
          <g key={drop} transform={`translate(0 ${drop})`}>
            <g transform={FLOOR}>{face}</g>
          </g>
        ))}
      </g>
      <g className="iso-logo-top">
        <g transform={FLOOR}>{face}</g>
      </g>
    </svg>
  );
}

/**
 * The mark as a loading indicator. Every quarter turn lands on the same
 * shape, so the loop looks seamless.
 */
export function LogoLoader({ className }: { className?: string }) {
  return (
    <span
      role="status"
      aria-label="Loading"
      className={cn("inline-flex align-[-0.15em]", className)}
    >
      <Logo className="logo-loading text-foreground/70 size-full" />
    </span>
  );
}
