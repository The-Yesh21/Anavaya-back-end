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

// Pre-extracted SIL-OFL Bodoni Moda Italic (opsz=96, wght=700) glyph outlines for "Anvaya".
// Embedding the paths removes any runtime font fetch or opentype.js dependency.
const ANVAYA_SIGNATURE = {
  viewBox: "-10.8 30.0 373.2 114.5",
  width: 373.2,
  height: 114.5,
  fontSize: 100,
  glyphs: [
    {
      char: "A",
      d: "M4.5 112.5 48.7 36H53.8L63.2 112.5H46.8L40.4 50.8L4.8 112.5ZM-4.8 112.5V112.3H17.2V112.5ZM35.2 112.5V112.3H70.2V112.5ZM18.8 88.1V87.9H51.2V88.1Z",
    },
    {
      char: "n",
      d: "M115.6 113.5Q111.5 113.5 109.3 111.4Q107.2 109.3 107.2 105.8Q107.2 104.6 107.4 103.4Q107.7 102.2 107.9 101.3L113.9 80.7Q115 76.8 115.5 74.1Q116 71.4 115.5 70Q115 68.5 113.2 68.5Q111.6 68.5 109.2 71Q106.7 73.4 104 77.7Q101.3 81.9 98.9 87.4Q96.4 93 94.8 99.2H94.6Q95.7 95.1 97.5 90.5Q99.2 85.9 101.6 81.5Q103.9 77 106.6 73.4Q109.4 69.8 112.4 67.7Q115.4 65.5 118.6 65.5Q122.7 65.5 125 67.5Q127.2 69.5 127.8 72.9Q128.3 76.3 127.1 80.5L119.3 107.8Q119.2 108.2 119.1 108.7Q119 109.3 119 109.7Q119 110.5 119.3 110.9Q119.6 111.4 120.4 111.4Q123.6 111.4 126.8 107.7Q129.9 104 133 96.6L133.2 96.6Q130.7 102.7 128.1 106.4Q125.4 110.1 122.3 111.8Q119.2 113.5 115.6 113.5ZM78.3 112.5 89.9 66.7H82.7V66.5H103.2L91.4 112.5Z",
    },
    {
      char: "v",
      d: "M157.6 113.5Q152.8 113.5 149.5 111.9Q146.1 110.3 144.8 107.2Q143.4 104.1 144.6 99.4L151.5 70.4Q151.6 69.9 151.7 69.3Q151.8 68.7 151.8 68.4Q151.8 67.7 151.4 67.4Q151.1 67 150.3 67Q149.1 67 147.8 67.7Q146.4 68.3 144.9 69.9Q143.4 71.5 141.7 74.4Q140 77.3 138.1 81.8L138 81.8Q139.3 78.6 140.8 75.7Q142.2 72.8 144.1 70.5Q145.9 68.2 148.3 66.9Q150.7 65.5 153.7 65.5Q158.2 65.5 160.9 68Q163.6 70.5 163.6 73.9Q163.6 75 163.3 76.2Q163.1 77.4 162.9 78.4L157.8 100.4Q156.7 105.2 156.4 107.8Q156.1 110.5 156.8 111.5Q157.6 112.6 159.6 112.6Q163.1 112.6 166.8 110.4Q170.5 108.2 174 104.4Q177.5 100.7 180.3 96Q183.2 91.4 184.8 86.4Q186.5 81.4 186.5 76.8Q186.5 73.7 185.4 71.2Q184.4 68.7 182.3 67.3Q180.3 65.8 177.4 65.8V65.7Q179.8 65.7 181.5 66.8Q183.3 67.9 184.3 69.8Q185.3 71.7 185.3 74Q185.3 77.4 183 79.7Q180.7 82 177.4 82Q173.7 82 171.5 79.8Q169.3 77.5 169.3 73.8Q169.3 70.4 171.6 68Q173.9 65.6 177.4 65.6Q180.3 65.6 182.4 67.1Q184.5 68.6 185.6 71.1Q186.7 73.7 186.7 76.8Q186.7 81.4 185 86.5Q183.4 91.5 180.4 96.3Q177.5 101.1 173.8 105Q170.1 108.9 165.9 111.2Q161.8 113.5 157.6 113.5Z",
    },
    {
      char: "a",
      d: "M204.2 113.5Q197.3 113.5 194.2 109.1Q191.2 104.8 191.2 97.2Q191.2 91.5 193.3 85.9Q195.4 80.2 199 75.7Q202.6 71 207 68.3Q211.5 65.5 216.1 65.5Q219.3 65.5 221 67.2Q222.7 68.9 223.4 71.6Q224 74.4 224 77.5Q224 79.9 223.4 83.5Q222.9 87.1 221.7 91.2Q220.6 95.2 218.9 99.2Q217.2 103.1 215 106.3Q212.8 109.6 210.1 111.5Q207.4 113.5 204.2 113.5ZM208.5 110.6Q210.7 110.6 212.9 108.4Q215 106.2 217 102.5Q219 98.8 220.5 94.4Q222 90 222.9 85.5Q223.8 81 223.8 77.3Q223.8 74.7 223.4 72.7Q223 70.7 222 69.5Q221.1 68.3 219.4 68.3Q217.4 68.3 215.2 70.7Q213.1 73.1 211.1 77Q209.1 80.9 207.6 85.5Q206 90.2 205.1 94.7Q204.1 99.2 204.1 102.7Q204.1 106.6 205.3 108.6Q206.5 110.6 208.5 110.6ZM226.9 113.5Q222.5 113.5 220.6 111.3Q218.6 109.2 218.6 105.8Q218.6 104.8 218.7 104Q218.8 103.2 218.9 102.8L220.3 95.7L222.5 88L223.7 81L227.3 66.5H240.7L229.4 109.2Q229.2 110 229.2 110.8Q229.2 111.3 229.5 111.7Q229.8 112.1 230.5 112.1Q232.2 112.1 234.1 110.9Q236.1 109.7 238.4 106.3Q240.8 103 243.5 96.6L243.6 96.6Q241.3 102.1 238.9 105.9Q236.6 109.7 233.7 111.6Q230.8 113.5 226.9 113.5Z",
    },
    {
      char: "y",
      d: "M251.7 138.5Q247.9 138.5 245 136.8Q242.2 135.1 240.6 132.1Q239.1 129.2 239.1 125.6Q239.1 123.5 240.1 121.5Q241.2 119.5 243 118.2Q244.8 117 247.2 117Q249 117 250.7 117.8Q252.5 118.7 253.7 120.3Q254.8 122 254.8 124.3Q254.8 127.5 252.7 129.7Q250.6 131.8 247.5 131.8Q245.5 131.8 243.6 131.1Q241.6 130.3 240.4 128.9Q239.2 127.5 239.2 125.6H239.3Q239.3 129.2 240.8 132Q242.4 134.9 245.2 136.6Q248 138.3 251.7 138.3Q256.1 138.3 260.9 135.6Q265.8 132.9 270.7 128.3Q275.6 123.7 280.3 118Q285 112.2 289 106.1Q293 100 296.1 94.2Q299.2 88.4 300.9 83.7Q302.6 78.9 302.6 76.1Q302.6 73.8 301.7 71.4Q300.7 69 298.6 67.4Q296.6 65.8 293.2 65.8V65.7Q295.8 65.7 297.8 66.8Q299.8 67.9 300.9 69.8Q302 71.5 302 73.4Q302 75.6 300.8 77.3Q299.6 79 297.7 80Q295.8 80.9 293.6 80.9Q289.8 80.9 287.4 78.7Q285 76.6 285 73.2Q285 70 287.4 67.8Q289.7 65.5 293.2 65.5Q296.7 65.5 298.8 67.2Q300.9 68.9 301.9 71.4Q302.8 73.8 302.8 76.2Q302.8 78.9 301.1 83.7Q299.4 88.4 296.3 94.2Q293.3 100 289.2 106.1Q285.2 112.3 280.6 118.1Q275.9 123.8 270.9 128.4Q266 133.1 261.1 135.8Q256.2 138.5 251.7 138.5ZM275.9 122.7Q274.1 119.5 272.2 115Q270.2 110.5 268.4 105.2Q266.5 100 264.7 94.6Q263 89.3 261.5 84.5Q260 79.7 258.9 76Q257.7 72.3 257 70.5Q256.7 69.8 256 68.7Q255.4 67.7 253.7 67.7Q252.1 67.7 249.4 69.9Q246.7 72 244.5 77.9L244.3 77.8Q246 73.3 248.4 70.6Q250.8 67.9 253.8 66.8Q256.8 65.5 260.1 65.5Q265.9 65.5 268.5 68.2Q271.2 70.8 272.4 74.9Q273.4 78.3 274.7 83Q276 87.6 277.6 92.7Q279.3 97.8 281.3 102.5Q283.3 107.3 285.8 110.9Q284.6 112.5 283.5 113.9Q282.5 115.3 281.4 116.6Q280.3 118 278.9 119.4Q277.6 120.9 275.9 122.7Z",
    },
    {
      char: "a",
      d: "M317 113.5Q310.1 113.5 307.1 109.1Q304.1 104.8 304.1 97.2Q304.1 91.5 306.2 85.9Q308.3 80.2 311.9 75.7Q315.5 71 319.9 68.3Q324.3 65.5 328.9 65.5Q332.1 65.5 333.8 67.2Q335.6 68.9 336.2 71.6Q336.9 74.4 336.9 77.5Q336.9 79.9 336.3 83.5Q335.7 87.1 334.6 91.2Q333.4 95.2 331.7 99.2Q330.1 103.1 327.8 106.3Q325.6 109.6 322.9 111.5Q320.2 113.5 317 113.5ZM321.4 110.6Q323.5 110.6 325.7 108.4Q327.9 106.2 329.9 102.5Q331.8 98.8 333.4 94.4Q334.9 90 335.8 85.5Q336.7 81 336.7 77.3Q336.7 74.7 336.3 72.7Q335.9 70.7 334.9 69.5Q333.9 68.3 332.3 68.3Q330.2 68.3 328.1 70.7Q325.9 73.1 324 77Q322 80.9 320.4 85.5Q318.8 90.2 317.9 94.7Q317 99.2 317 102.7Q317 106.6 318.1 108.6Q319.3 110.6 321.4 110.6ZM339.7 113.5Q335.4 113.5 333.4 111.3Q331.4 109.2 331.4 105.8Q331.4 104.8 331.5 104Q331.6 103.2 331.7 102.8L333.1 95.7L335.4 88L336.6 81L340.1 66.5H353.6L342.2 109.2Q342 110 342 110.8Q342 111.3 342.3 111.7Q342.7 112.1 343.4 112.1Q345 112.1 347 110.9Q348.9 109.7 351.3 106.3Q353.6 103 356.3 96.6L356.5 96.6Q354.2 102.1 351.8 105.9Q349.4 109.7 346.6 111.6Q343.7 113.5 339.7 113.5Z",
    },
  ],
} as const;

const STAGGER_SECONDS = 0.1;

/**
 * Animated SVG signature reveal that traces each glyph outline and fills it in.
 * Uses pre-extracted Bodoni Moda Italic vector paths for "Anvaya" with zero extra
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
          const fillDelay = charDelay + duration * 0.45;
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
                  `stroke-opacity 0.35s ease-out ${strokeFadeDelay}s`,
                ].join(", "),
          };

          return (
            <path
              key={`${glyph.char}-${index}`}
              d={glyph.d}
              pathLength={1}
              fill={color}
              stroke={penColor}
              strokeWidth={1.65}
              strokeLinecap="round"
              strokeLinejoin="round"
              style={pathStyle}
            />
          );
        })}
      </svg>
    );
  }

  const fallbackWidth = Math.max(fontSize * text.length * 0.65, fontSize * 2);
  const fallbackHeight = fontSize * 1.45;
  const fallbackStyle: CSSProperties = {
    fontFamily: '"Bodoni Moda", Georgia, serif',
    fontStyle: "italic",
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
