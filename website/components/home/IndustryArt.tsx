/**
 * Flat illustrations for the industry cards, drawn to match the site's other artwork: dark green outlines,
 * warm fills, objects standing on a pale plate. The objects float gently (.industry-float in globals.css),
 * each card a little out of step with the next.
 */
export type IndustryArtKey =
  | 'food'
  | 'textile'
  | 'chemical'
  | 'pharma'
  | 'cosmetics'
  | 'plastic'
  | 'paper'
  | 'furniture'
  | 'electronics'
  | 'automotive'
  | 'metal'
  | 'construction'
  | 'coconut'
  | 'machinery';

const C = {
  line: '#264b43',
  plate: '#e5eee8',
  cream: '#fbf8ef',
  tan: '#e6b36c',
  amber: '#d0913a',
  rust: '#b86a38',
  brown: '#8a5a3c',
  green: '#8fb27c',
  mint: '#9cc9b3',
  sky: '#bcdbe6',
  steel: '#b9c4c0',
  dark: '#5b6f69',
};

export default function IndustryArt({ art, index, className = '' }: { art: IndustryArtKey; index: number; className?: string }) {
  return (
    <svg viewBox="0 0 600 360" className={className} role="presentation" aria-hidden="true">
      <g stroke={C.line} strokeWidth={4} strokeLinejoin="round" strokeLinecap="round">
        <ellipse cx="300" cy="268" rx="210" ry="46" fill={C.plate} />
        <g className="industry-float" style={{ animationDelay: `${(index % 7) * -0.5}s` }}>
          {drawings[art]}
        </g>
      </g>
    </svg>
  );
}

const drawings: Record<IndustryArtKey, React.ReactNode> = {
  // Bottled water and a glass of juice.
  food: (
    <>
      <path d="M215 95h40v25c22 10 30 25 30 45v80a12 12 0 0 1-12 12h-76a12 12 0 0 1-12-12v-80c0-20 8-35 30-45Z" fill={C.sky} />
      <rect x="212" y="78" width="46" height="20" rx="5" fill={C.mint} />
      <path d="M186 180h98" stroke={C.cream} strokeWidth={8} />
      <path d="M335 150h90l-12 100a10 10 0 0 1-10 9h-46a10 10 0 0 1-10-9Z" fill={C.cream} />
      <path d="M339 182h82l-8 66a8 8 0 0 1-8 7h-50a8 8 0 0 1-8-7Z" fill={C.amber} stroke="none" />
      <path d="M395 150l20-55" />
      <circle cx="420" cy="140" r="16" fill={C.tan} />
    </>
  ),
  // A shirt and a roll of fabric.
  textile: (
    <>
      <path d="M190 100l40-18c8 14 24 22 40 22s32-8 40-22l40 18 22 50-38 16-10-20v104H216V146l-10 20-38-16Z" fill={C.mint} />
      <path d="M250 104c6 10 14 16 20 16s14-6 20-16" fill="none" />
      <ellipse cx="420" cy="200" rx="22" ry="56" fill={C.rust} />
      <path d="M420 144h40c12 0 22 25 22 56s-10 56-22 56h-40" fill={C.rust} />
      <ellipse cx="420" cy="200" rx="22" ry="56" fill={C.tan} />
      <ellipse cx="420" cy="200" rx="8" ry="20" fill={C.cream} />
    </>
  ),
  // A lab flask and a spray bottle of cleaner.
  chemical: (
    <>
      <path d="M220 90h40v60l50 90a12 12 0 0 1-11 18H181a12 12 0 0 1-11-18l50-90Z" fill={C.cream} />
      <path d="M196 200h88l22 40a8 8 0 0 1-7 12H181a8 8 0 0 1-7-12Z" fill={C.green} stroke="none" />
      <path d="M214 90h52" />
      <circle cx="225" cy="225" r="6" fill={C.cream} />
      <circle cx="255" cy="212" r="4" fill={C.cream} />
      <path d="M380 150h60v100a10 10 0 0 1-10 10h-40a10 10 0 0 1-10-10Z" fill={C.sky} />
      <path d="M390 150v-22h40v22" fill={C.mint} />
      <path d="M390 128h-30l-8 14h38" fill={C.mint} />
      <path d="M430 132l20 26" />
      <rect x="392" y="185" width="36" height="40" rx="4" fill={C.cream} />
    </>
  ),
  // A medicine bottle and capsules.
  pharma: (
    <>
      <rect x="190" y="120" width="110" height="140" rx="14" fill={C.cream} />
      <rect x="182" y="92" width="126" height="34" rx="8" fill={C.rust} />
      <rect x="205" y="160" width="80" height="62" rx="6" fill={C.mint} />
      <path d="M245 176v30M230 191h30" stroke={C.cream} strokeWidth={8} />
      <g transform="rotate(-30 400 215)">
        <rect x="350" y="195" width="100" height="40" rx="20" fill={C.cream} />
        <path d="M400 195h30a20 20 0 0 1 0 40h-30Z" fill={C.amber} />
      </g>
      <g transform="rotate(20 420 250)">
        <rect x="390" y="238" width="64" height="26" rx="13" fill={C.green} />
      </g>
    </>
  ),
  // A pump bottle and a bar of soap.
  cosmetics: (
    <>
      <rect x="200" y="140" width="90" height="120" rx="18" fill={C.mint} />
      <rect x="226" y="112" width="38" height="30" rx="4" fill={C.cream} />
      <path d="M245 112V90h30" fill="none" />
      <path d="M275 84v14" />
      <rect x="216" y="180" width="58" height="44" rx="6" fill={C.cream} />
      <rect x="340" y="205" width="130" height="55" rx="22" fill={C.tan} />
      <path d="M365 232h80" stroke={C.cream} strokeWidth={8} />
      <circle cx="372" cy="180" r="12" fill={C.cream} />
      <circle cx="402" cy="166" r="8" fill={C.cream} />
      <circle cx="425" cy="186" r="10" fill={C.cream} />
    </>
  ),
  // A plastic tub and a rubber tyre.
  plastic: (
    <>
      <path d="M170 150h140l-14 106a8 8 0 0 1-8 7h-96a8 8 0 0 1-8-7Z" fill={C.sky} />
      <rect x="162" y="132" width="156" height="24" rx="8" fill={C.mint} />
      <path d="M190 190h100M195 225h90" stroke={C.cream} strokeWidth={6} />
      <circle cx="415" cy="200" r="62" fill={C.dark} />
      <circle cx="415" cy="200" r="30" fill={C.steel} />
      <circle cx="415" cy="200" r="8" fill={C.cream} />
      <path d="M415 138v14M415 248v14M353 200h14M463 200h14M371 156l10 10M449 234l10 10M459 156l-10 10M381 234l-10 10" stroke={C.cream} strokeWidth={5} />
    </>
  ),
  // A shipping carton and a tissue roll.
  paper: (
    <>
      <path d="M170 150l80-30 80 30v100l-80 20-80-20Z" fill={C.tan} />
      <path d="M170 150l80 26 80-26M250 176v94" fill="none" />
      <path d="M210 135l80 28" stroke={C.cream} strokeWidth={8} />
      <path d="M190 196l40 12v28l-40-12Z" fill={C.cream} />
      <rect x="370" y="150" width="90" height="105" rx="8" fill={C.cream} />
      <ellipse cx="415" cy="150" rx="45" ry="14" fill={C.cream} />
      <ellipse cx="415" cy="150" rx="14" ry="5" fill={C.steel} />
      <path d="M460 230c20 0 30 10 30 30h-30" fill={C.cream} />
    </>
  ),
  // A chair and a side table.
  furniture: (
    <>
      <path d="M195 90h70a8 8 0 0 1 8 8v92h-86V98a8 8 0 0 1 8-8Z" fill={C.rust} />
      <rect x="180" y="185" width="100" height="22" rx="6" fill={C.tan} />
      <path d="M190 207v55M270 207v55M200 207l-6 55" fill="none" strokeWidth={8} stroke={C.brown} />
      <path d="M205 115h50M205 140h50" stroke={C.tan} strokeWidth={6} />
      <rect x="330" y="170" width="150" height="20" rx="6" fill={C.tan} />
      <path d="M345 190v72M465 190v72" stroke={C.brown} strokeWidth={10} />
      <path d="M380 170v-30h50v30" fill={C.green} />
      <path d="M405 140c-14-24 0-40 0-40s14 16 0 40" fill={C.green} />
    </>
  ),
  // A circuit board and a microchip.
  electronics: (
    <>
      <rect x="170" y="120" width="170" height="130" rx="12" fill={C.green} />
      <path d="M195 150h40v30h50M195 220h70v-20h50M300 140v40" fill="none" stroke={C.cream} strokeWidth={5} />
      <circle cx="195" cy="150" r="7" fill={C.tan} />
      <circle cx="195" cy="220" r="7" fill={C.tan} />
      <circle cx="300" cy="140" r="7" fill={C.tan} />
      <rect x="250" y="200" width="44" height="30" rx="4" fill={C.dark} />
      <rect x="380" y="160" width="90" height="90" rx="10" fill={C.dark} />
      <rect x="400" y="180" width="50" height="50" rx="6" fill={C.steel} />
      <path d="M395 160v-16M425 160v-16M455 160v-16M395 266v-16M425 266v-16M455 266v-16M380 185h-16M380 215h-16M486 185h-16M486 215h-16" />
    </>
  ),
  // A wheel and a gear.
  automotive: (
    <>
      <circle cx="240" cy="190" r="72" fill={C.dark} />
      <circle cx="240" cy="190" r="46" fill={C.steel} />
      <circle cx="240" cy="190" r="12" fill={C.cream} />
      <path d="M240 144v34M240 202v34M194 190h34M252 190h34" stroke={C.dark} strokeWidth={6} />
      <path d="M410 140l12 0 5 18 15 6 16-10 9 9-10 16 6 15 18 5v12l-18 5-6 15 10 16-9 9-16-10-15 6-5 18h-12l-5-18-15-6-16 10-9-9 10-16-6-15-18-5v-12l18-5 6-15-10-16 9-9 16 10 15-6Z" fill={C.amber} />
      <circle cx="416" cy="200" r="22" fill={C.cream} />
    </>
  ),
  // A steel I-beam and stacked pipes.
  metal: (
    <>
      <path d="M160 150h170v22h-70v56h70v22H160v-22h70v-56h-70Z" fill={C.steel} />
      <path d="M175 160h140" stroke={C.cream} strokeWidth={5} />
      <circle cx="390" cy="235" r="24" fill={C.steel} />
      <circle cx="440" cy="235" r="24" fill={C.steel} />
      <circle cx="415" cy="193" r="24" fill={C.steel} />
      <circle cx="390" cy="235" r="11" fill={C.dark} />
      <circle cx="440" cy="235" r="11" fill={C.dark} />
      <circle cx="415" cy="193" r="11" fill={C.dark} />
    </>
  ),
  // Bricks and a bag of cement.
  construction: (
    <>
      <rect x="160" y="222" width="80" height="36" rx="4" fill={C.rust} />
      <rect x="244" y="222" width="80" height="36" rx="4" fill={C.rust} />
      <rect x="202" y="182" width="80" height="36" rx="4" fill={C.rust} />
      <rect x="222" y="142" width="80" height="36" rx="4" fill={C.amber} />
      <path d="M370 150c30-12 70-12 100 0l10 100c-40 14-80 14-120 0Z" fill={C.cream} />
      <rect x="385" y="185" width="70" height="40" rx="4" fill={C.steel} />
      <path d="M398 205h44" stroke={C.cream} strokeWidth={6} />
    </>
  ),
  // A coconut, its open half and a bottle of coconut oil.
  coconut: (
    <>
      <ellipse cx="215" cy="205" rx="62" ry="54" fill={C.brown} />
      <ellipse cx="285" cy="200" rx="52" ry="44" fill={C.brown} />
      <ellipse cx="285" cy="198" rx="40" ry="33" fill={C.cream} />
      <path d="M380 130h40v22c16 8 22 20 22 36v62a10 10 0 0 1-10 10h-64a10 10 0 0 1-10-10v-62c0-16 6-28 22-36Z" fill={C.cream} />
      <path d="M368 200h64v50a10 10 0 0 1-10 10h-44a10 10 0 0 1-10-10Z" fill={C.tan} stroke="none" />
      <rect x="376" y="112" width="48" height="20" rx="5" fill={C.green} />
      <path d="M455 120c30 6 40 40 20 70-16-24-26-48-20-70Z" fill={C.green} />
    </>
  ),
  // A machine with a gear and a control panel.
  machinery: (
    <>
      <rect x="170" y="130" width="200" height="128" rx="12" fill={C.mint} />
      <rect x="190" y="150" width="70" height="46" rx="6" fill={C.cream} />
      <circle cx="210" cy="225" r="9" fill={C.rust} />
      <circle cx="240" cy="225" r="9" fill={C.amber} />
      <path d="M318 166l9 0 4 13 11 4 11-7 7 7-7 11 4 11 13 4v9l-13 4-4 11 7 11-7 7-11-7-11 4-4 13h-9l-4-13-11-4-11 7-7-7 7-11-4-11-13-4v-9l13-4 4-11-7-11 7-7 11 7 11-4Z" fill={C.tan} />
      <circle cx="322" cy="211" r="15" fill={C.cream} />
      <rect x="400" y="170" width="64" height="88" rx="8" fill={C.steel} />
      <path d="M432 170v-40h-60" fill="none" strokeWidth={8} />
      <path d="M410 195h44M410 215h44M410 235h44" stroke={C.cream} strokeWidth={5} />
    </>
  ),
};
