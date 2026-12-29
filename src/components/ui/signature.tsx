import { useEffect, useRef, useState, type CSSProperties } from "react";
import { cn } from "@/lib/utils";

export interface SignatureProps {
  /** The content to convert into a handwriting path. */
  text?: string;
  /** Stroke and fill color for the signature. */
  color?: string;
  /** Optional stroke color override during the draw pass (defaults to `color`). */
  strokeColor?: string;
  /** Font size used to scale the rendered signature SVG. */
  fontSize?: number;
  /** Animation duration in seconds for each character. */
  duration?: number;
  /** Delay before the first character starts animating (in seconds). */
  delay?: number;
  /** Additional CSS classes to apply to the SVG element. */
  className?: string;
  /** Whether to trigger animation only when element is in viewport. */
  inView?: boolean;
  /** Optional external playback trigger (overrides mount/inView start when provided). */
  active?: boolean;
}

// Pre-extracted SIL-OFL Cinzel Bold (wght=700) engraved Roman small-caps glyph paths for "Anvaya".
// Exported so 3D extrusion, sheen, and reflection layers share identical vector geometry.
export const ANVAYA_SIGNATURE = {
  viewBox: "-8.8 19.6 428.0 85.3",
  width: 428,
  height: 85.3,
  fontSize: 100,
  glyphs: [
    {
      char: "A",
      d: "M35.4 25.6 68 97H50.1L29.3 44.9ZM13.9 90.3Q13.1 92.3 13.6 93.7Q14.1 95.1 15.3 95.9Q16.5 96.6 17.7 96.6H18.6V97.6H-2.8V96.6Q-2.8 96.6 -2.4 96.6Q-1.9 96.6 -1.9 96.6Q0.4 96.6 2.8 95.2Q5.3 93.7 6.9 90.3ZM35.4 25.6 35.8 37.8 11 97.3H3.7L29.6 38.7Q29.9 38.1 30.6 36.5Q31.4 34.8 32.2 32.7Q33.1 30.6 33.8 28.6Q34.5 26.7 34.5 25.6ZM45.9 73.8V78H16.5V73.8ZM47.4 90.3H64.9Q66.6 93.7 69 95.2Q71.4 96.6 73.7 96.6Q73.7 96.6 74.1 96.6Q74.5 96.6 74.5 96.6V97.6H42.7V96.6H43.6Q45.6 96.6 47.1 95Q48.6 93.3 47.4 90.3Z",
    },
    {
      char: "n",
      d: "M86.8 36.2 145.5 87.8 146.5 98.9 87.9 47.3ZM87.2 91.5V97.6H79.8V96.6Q79.8 96.6 80.6 96.6Q81.4 96.6 81.4 96.6Q83.7 96.6 85.3 95.2Q86.9 93.7 86.9 91.5ZM100.6 91.5Q100.7 93.7 102.3 95.2Q103.9 96.6 106.1 96.6Q106.1 96.6 106.9 96.6Q107.7 96.6 107.7 96.6V97.6H100.4V91.5ZM86.8 36.2 100.6 51.2 100.6 97.6H86.9V47.6Q86.9 42.5 86.4 39.3Q85.9 36.2 85.9 36.2ZM146.4 37.6V87.2Q146.4 90.7 146.6 93.3Q146.9 96 147.2 97.4Q147.4 98.9 147.4 98.9H146.5L132.7 83L132.7 37.6ZM146.1 43.7V37.6H153.6V38.6Q153.6 38.6 152.7 38.6Q151.9 38.6 151.9 38.6Q149.7 38.6 148 40Q146.4 41.5 146.4 43.7ZM132.7 43.7Q132.6 41.5 131 40Q129.5 38.6 127.2 38.6Q127.2 38.6 126.3 38.6Q125.5 38.6 125.5 38.6V37.6H132.9V43.7Z",
    },
    {
      char: "v",
      d: "M193.8 98.9 164.4 38.1H181.4L199.6 80.5ZM193.8 98.9 193.4 87.2 215.1 37.9H222.4L199.3 86.7Q199.1 87.2 198.4 88.8Q197.7 90.3 196.9 92.2Q196.1 94.2 195.4 96Q194.8 97.8 194.7 98.9ZM212.3 44.2Q213.4 41.5 212.1 40Q210.7 38.5 208.9 38.5H208.2V37.6H228.1V38.6Q228.1 38.6 227.7 38.6Q227.3 38.6 227.3 38.6Q225.3 38.6 223.1 39.9Q220.9 41.1 219.4 44.2ZM184 44.2H167.4Q165.9 41.1 163.8 39.9Q161.6 38.6 159.6 38.6Q159.6 38.6 159.2 38.6Q158.9 38.6 158.9 38.6V37.6H188.2V38.5H187.4Q185.8 38.5 184.4 40Q183 41.5 184 44.2Z",
    },
    {
      char: "a",
      d: "M253.4 34.9 283 97.1H266.1L247.5 53.2ZM234.6 91Q233.5 93.7 234.9 95.2Q236.3 96.6 238 96.6H238.8V97.6H218.8V96.6Q218.8 96.6 219.2 96.6Q219.6 96.6 219.6 96.6Q221.6 96.6 223.8 95.3Q226 94.1 227.4 91ZM253.4 34.9 253.6 46.9 231.9 97.3H224.5L247.9 47Q248.1 46.4 248.8 44.8Q249.5 43.3 250.3 41.4Q251.1 39.4 251.8 37.7Q252.5 35.9 252.6 34.9ZM262.1 78V81.9H236.6V78ZM263.6 91H280.1Q281.6 94.1 283.8 95.3Q286 96.6 288 96.6Q288 96.6 288.4 96.6Q288.8 96.6 288.8 96.6V97.6H259.4V96.6H260.2Q261.9 96.6 263.3 95.2Q264.7 93.7 263.6 91Z",
    },
    {
      char: "y",
      d: "M303.7 37.7 322.5 70.2 309.2 71.7 287.3 37.7ZM323.1 70.4V97.6H308.7V70.6ZM337.3 37.7H344.6L322.1 72.4L317.4 71.5ZM333.7 43.8Q334.8 41.9 333.7 40.3Q332.6 38.6 330.7 38.6Q330.7 38.6 330.1 38.6Q329.5 38.6 329.5 38.6V37.6H351V38.6H349.7Q347 38.6 344.6 40.1Q342.3 41.5 340.9 43.5ZM307.2 43.8 291 43.5Q289.6 41.4 287.3 40Q285 38.6 282.2 38.6H281V37.6H311.4V38.6Q311.4 38.6 310.8 38.6Q310.3 38.6 310.3 38.6Q308.3 38.6 307.2 40.3Q306.2 42 307.2 43.8ZM309 91.3V97.6H301.9V96.6Q302 96.6 302.5 96.6Q303.1 96.6 303.1 96.6Q305.4 96.6 307 95.1Q308.6 93.5 308.7 91.3ZM322.9 91.3H323.1Q323.2 93.5 324.8 95.1Q326.5 96.6 328.7 96.6Q328.7 96.6 329.3 96.6Q329.9 96.6 329.9 96.6V97.6H322.9Z",
    },
    {
      char: "a",
      d: "M377.8 34.9 407.4 97.1H390.5L371.9 53.2ZM359 91Q357.9 93.7 359.3 95.2Q360.7 96.6 362.4 96.6H363.2V97.6H343.2V96.6Q343.2 96.6 343.6 96.6Q344 96.6 344 96.6Q346 96.6 348.2 95.3Q350.4 94.1 351.8 91ZM377.8 34.9 378 46.9 356.3 97.3H348.9L372.3 47Q372.5 46.4 373.2 44.8Q373.9 43.3 374.7 41.4Q375.5 39.4 376.2 37.7Q376.9 35.9 377 34.9ZM386.5 78V81.9H361V78ZM388 91H404.5Q406 94.1 408.2 95.3Q410.4 96.6 412.4 96.6Q412.4 96.6 412.8 96.6Q413.2 96.6 413.2 96.6V97.6H383.8V96.6H384.6Q386.3 96.6 387.7 95.2Q389.1 93.7 388 91Z",
    },
  ],
} as const;

const STAGGER_SECONDS = 0.095;

/**
 * Animated SVG signature reveal that traces each glyph outline and fills it in.
 * Uses pre-extracted Cinzel Bold Roman small-caps vector paths for "Anvaya" with zero
 * runtime dependencies, and falls back to SVG text outlining for arbitrary strings.
 */
export function Signature({
  text = "Signature",
  color = "#000",
  strokeColor,
  fontSize = 14,
  duration = 1.5,
  delay = 0,
  className,
  inView = false,
  active: controlledActive,
}: SignatureProps) {
  const ref = useRef<SVGSVGElement | null>(null);
  const [triggered, setTriggered] = useState(!inView);
  const [drawn, setDrawn] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);

  const isControlled = controlledActive !== undefined;
  const shouldPlay = isControlled ? controlledActive : triggered;
  const penColor = strokeColor ?? color;

  useEffect(() => {
    setReducedMotion(window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }, []);

  useEffect(() => {
    if (isControlled || !inView) {
      setTriggered(true);
      return;
    }
    const node = ref.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setTriggered(true);
          observer.disconnect();
        }
      },
      { threshold: 0.25 },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [inView, isControlled]);

  useEffect(() => {
    if (!shouldPlay) {
      setDrawn(false);
      return;
    }
    if (reducedMotion) {
      setDrawn(true);
      return;
    }
    let raf1 = 0;
    let raf2 = 0;
    // Double rAF guarantees the browser paints dashoffset=1 before transitioning to 0.
    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => setDrawn(true));
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
    };
  }, [shouldPlay, reducedMotion]);

  if (text === "Anvaya") {
    const scale = fontSize / ANVAYA_SIGNATURE.fontSize;
    const width = ANVAYA_SIGNATURE.width * scale;
    const height = ANVAYA_SIGNATURE.height * scale;

    return (
      <svg
        ref={ref}
        role="img"
        aria-label={text}
        viewBox={ANVAYA_SIGNATURE.viewBox}
        width={width}
        height={height}
        className={cn("overflow-visible select-none", className)}
      >
        {ANVAYA_SIGNATURE.glyphs.map((glyph, index) => {
          const charDelay = delay + index * STAGGER_SECONDS;
          const fillDelay = charDelay + duration * 0.42;
          const fillDuration = Math.max(0.28, duration * 0.45);
          const strokeFadeDelay = charDelay + duration * 0.72;
          const pathStyle: CSSProperties = {
            strokeDasharray: 1,
            strokeDashoffset: drawn ? 0 : 1,
            fillOpacity: drawn ? 1 : 0,
            strokeOpacity: drawn ? 0 : 1,
            transition: reducedMotion
              ? "none"
              : [
                  `stroke-dashoffset ${duration}s cubic-bezier(0.22, 1, 0.36, 1) ${charDelay}s`,
                  `fill-opacity ${fillDuration}s ease-out ${fillDelay}s`,
                  `stroke-opacity 0.32s ease-out ${strokeFadeDelay}s`,
                ].join(", "),
          };

          return (
            <path
              key={`${glyph.char}-${index}`}
              d={glyph.d}
              pathLength={1}
              fill={color}
              stroke={penColor}
              strokeWidth={1.75}
              strokeLinecap="round"
              strokeLinejoin="round"
              style={pathStyle}
            />
          );
        })}
      </svg>
    );
  }

  const fallbackWidth = Math.max(fontSize * text.length * 0.68, fontSize * 2);
  const fallbackHeight = fontSize * 1.45;
  const fallbackStyle: CSSProperties = {
    fontFamily: '"Cinzel", Georgia, serif',
    fontWeight: 700,
    fontSize,
    strokeDasharray: 480,
    strokeDashoffset: drawn ? 0 : 480,
    fillOpacity: drawn ? 1 : 0,
    transition: reducedMotion
      ? "none"
      : `stroke-dashoffset ${duration}s cubic-bezier(0.22, 1, 0.36, 1) ${delay}s, fill-opacity ${Math.max(0.28, duration * 0.45)}s ease-out ${delay + duration * 0.45}s`,
  };

  return (
    <svg
      ref={ref}
      role="img"
      aria-label={text}
      viewBox={`0 0 ${fallbackWidth} ${fallbackHeight}`}
      width={fallbackWidth}
      height={fallbackHeight}
      className={cn("overflow-visible select-none", className)}
    >
      <text
        x="2"
        y={fontSize * 1.08}
        fill={color}
        stroke={penColor}
        strokeWidth={Math.max(0.8, fontSize * 0.03)}
        style={fallbackStyle}
      >
        {text}
      </text>
    </svg>
  );
}
