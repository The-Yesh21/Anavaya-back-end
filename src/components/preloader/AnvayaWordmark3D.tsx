import { memo, type CSSProperties, type RefObject } from "react";
import { ANVAYA_SIGNATURE, Signature } from "@/components/ui/signature";

export interface AnvayaWordmark3DProps {
  /** Triggers the signature stroke draw and 3D extrusion rise. */
  active: boolean;
  /** Primary face fill color. */
  color: string;
  /** Accent gold used for the pen draw pass and front bevel step. */
  accentColor: string;
  /** Skip entrance animation when reduced motion is preferred. */
  reducedMotion: boolean;
  /** Ref for the GSAP-animated metallic sheen band. */
  sheenRef: RefObject<SVGRectElement | null>;
}

// Back-to-front metallic slate -> antique gold extrusion ramp.
const DEPTH_COLORS = [
  "#13202B",
  "#1D2E3C",
  "#273B4C",
  "#334A5D",
  "#435A6B",
  "#586A72",
  "#736B58",
  "#927745",
  "#B4904C",
  "#D4B06A",
] as const;

const REFLECT_MASK = "linear-gradient(to top, rgba(0,0,0,0.88) 0%, transparent 72%)";
const BEVEL_TOP_MASK = "linear-gradient(to bottom, #000 0%, #000 44%, transparent 62%)";
const BEVEL_BOTTOM_MASK = "linear-gradient(to bottom, transparent 58%, #000 80%)";

/**
 * Composes the engraved Cinzel Bold 3D extruded "Anvaya" wordmark with:
 * - Multi-layer slate-to-gold 3D extrusion that rises outward as glyphs fill
 * - Preserved Signature stroke-draw handwriting reveal on the front face
 * - Metallic top/bottom bevel rim highlights
 * - GSAP-driven diagonal mirror sheen sweep
 * - Soft inverted floor reflection
 */
export const AnvayaWordmark3D = memo(function AnvayaWordmark3D({
  active,
  color,
  accentColor,
  reducedMotion,
  sheenRef,
}: AnvayaWordmark3DProps) {
  const showDepth = active || reducedMotion;
  const depthStep = 1.05;
  const maxLayer = DEPTH_COLORS.length;

  const layerStyle = (index: number): CSSProperties => {
    const step = maxLayer - index;
    const tx = showDepth ? step * depthStep : 0;
    const ty = showDepth ? step * depthStep * 1.05 : 0;
    const delay = 0.28 + (maxLayer - step) * 0.025;
    return {
      transform: `translate(${tx}px, ${ty}px)`,
      opacity: showDepth ? 1 : 0,
      transition: reducedMotion
        ? "none"
        : `transform 0.65s cubic-bezier(0.22, 1, 0.36, 1) ${delay}s, opacity 0.45s ease-out ${delay}s`,
    };
  };

  return (
    <div
      style={{
        position: "relative",
        display: "inline-grid",
        placeItems: "center",
        width: "clamp(15rem, 50vw, 31rem)",
        filter: showDepth ? "drop-shadow(10px 18px 24px rgba(10, 18, 28, 0.34))" : "none",
        transition: reducedMotion ? "none" : "filter 0.7s ease-out 0.35s",
      }}
    >
      {/* Layer 1: True 3D extruded bevel stack rising out behind the face */}
      <svg
        aria-hidden="true"
        viewBox={ANVAYA_SIGNATURE.viewBox}
        style={{
          gridArea: "1 / 1",
          width: "100%",
          height: "auto",
          overflow: "visible",
          pointerEvents: "none",
        }}
      >
        {DEPTH_COLORS.map((fill, index) => (
          <g key={fill} style={layerStyle(index)}>
            {ANVAYA_SIGNATURE.glyphs.map((glyph, gi) => (
              <path key={`${glyph.char}-${gi}`} d={glyph.d} fill={fill} />
            ))}
          </g>
        ))}
      </svg>

      {/* Layer 2: Signature stroke-draw handwriting reveal -> solid face fill */}
      <div style={{ gridArea: "1 / 1", width: "100%", position: "relative", zIndex: 2 }}>
        <Signature
          text="Anvaya"
          color={color}
          strokeColor={accentColor}
          fontSize={100}
          duration={0.78}
          delay={0}
          active={active}
          className="h-auto w-full"
        />
      </div>

      {/* Layer 3: Sculpted bevel rim highlights (bright crest + deep under-rim) */}
      <svg
        aria-hidden="true"
        viewBox={ANVAYA_SIGNATURE.viewBox}
        style={{
          gridArea: "1 / 1",
          width: "100%",
          height: "auto",
          overflow: "visible",
          pointerEvents: "none",
          zIndex: 3,
          opacity: showDepth ? 1 : 0,
          transition: reducedMotion ? "none" : "opacity 0.5s ease-out 0.65s",
          WebkitMaskImage: BEVEL_TOP_MASK,
          maskImage: BEVEL_TOP_MASK,
        }}
      >
        {ANVAYA_SIGNATURE.glyphs.map((glyph, gi) => (
          <path
            key={`top-${gi}`}
            d={glyph.d}
            fill="none"
            stroke="rgba(255, 250, 232, 0.85)"
            strokeWidth={0.95}
          />
        ))}
      </svg>

      <svg
        aria-hidden="true"
        viewBox={ANVAYA_SIGNATURE.viewBox}
        style={{
          gridArea: "1 / 1",
          width: "100%",
          height: "auto",
          overflow: "visible",
          pointerEvents: "none",
          zIndex: 3,
          opacity: showDepth ? 1 : 0,
          transition: reducedMotion ? "none" : "opacity 0.5s ease-out 0.65s",
          WebkitMaskImage: BEVEL_BOTTOM_MASK,
          maskImage: BEVEL_BOTTOM_MASK,
        }}
      >
        {ANVAYA_SIGNATURE.glyphs.map((glyph, gi) => (
          <path
            key={`bot-${gi}`}
            d={glyph.d}
            fill="none"
            stroke="rgba(20, 34, 45, 0.55)"
            strokeWidth={0.85}
          />
        ))}
      </svg>

      {/* Layer 4: Masked metallic mirror sheen gliding across the engraved face */}
      <svg
        aria-hidden="true"
        viewBox={ANVAYA_SIGNATURE.viewBox}
        style={{
          gridArea: "1 / 1",
          width: "100%",
          height: "auto",
          overflow: "visible",
          pointerEvents: "none",
          zIndex: 4,
          opacity: showDepth ? 0.95 : 0,
        }}
      >
        <defs>
          <mask id="anvaya-wordmark-mask">
            {ANVAYA_SIGNATURE.glyphs.map((glyph, gi) => (
              <path key={`mask-${gi}`} d={glyph.d} fill="#fff" />
            ))}
          </mask>
          <linearGradient id="anvaya-sheen-grad" x1="0%" y1="0%" x2="100%" y2="18%">
            <stop offset="0%" stopColor="rgba(255,252,240,0)" />
            <stop offset="38%" stopColor="rgba(255,248,225,0.18)" />
            <stop offset="50%" stopColor="rgba(255,252,240,0.92)" />
            <stop offset="62%" stopColor="rgba(212,176,106,0.52)" />
            <stop offset="100%" stopColor="rgba(255,252,240,0)" />
          </linearGradient>
        </defs>
        <g mask="url(#anvaya-wordmark-mask)">
          <rect
            ref={sheenRef}
            x={-180}
            y={0}
            width={150}
            height={130}
            fill="url(#anvaya-sheen-grad)"
            transform="skewX(-18)"
          />
        </g>
      </svg>

      {/* Layer 5: Subtle inverted mirror reflection below */}
      <svg
        aria-hidden="true"
        viewBox={ANVAYA_SIGNATURE.viewBox}
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          top: "100%",
          marginTop: "-0.08em",
          width: "100%",
          height: "auto",
          overflow: "visible",
          pointerEvents: "none",
          transform: "scaleY(-1)",
          transformOrigin: "center",
          opacity: showDepth ? 0.28 : 0,
          transition: reducedMotion ? "none" : "opacity 0.65s ease-out 0.72s",
          WebkitMaskImage: REFLECT_MASK,
          maskImage: REFLECT_MASK,
        }}
      >
        {ANVAYA_SIGNATURE.glyphs.map((glyph, gi) => (
          <path key={`ref-${gi}`} d={glyph.d} fill={color} />
        ))}
      </svg>
    </div>
  );
});
