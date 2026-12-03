// The still part of each seasonal theme: a faint scene behind the page, in
// four layers placed by globals.css (.fb-sky top right, .fb-left and
// .fb-right along the bottom corners, .fb-bank the strip across the bottom).
//
// Every layer is faded to around 15% (.festive-backdrop), so colours here can
// be confident: they come out as a gentle tint. `glowLeft` / `glowRight` are
// the exception, drawn brighter, for things meant to twinkle (tree lights).
//
// Layer sizes (SVG viewBox): sky 620×300, left 300×220, right 520×300.

const LEFT_GROUND = 'M0 220 L0 200 Q80 190 160 202 Q240 212 300 200 L300 220 Z';
const RIGHT_GROUND = 'M0 300 L0 272 Q120 252 250 262 Q380 272 520 250 L520 300 Z';

// ---------- shared pieces ----------

// Faint stars, always in the same places.
const STAR_SPOTS = [
  [37, 45, 1.4], [87, 110, 1], [143, 30, 1.2], [192, 80, 0.9], [236, 20, 1.3], [291, 95, 1], [341, 40, 1.5],
  [384, 135, 0.9], [434, 60, 1.2], [484, 25, 1], [533, 100, 1.3], [577, 50, 1], [118, 165, 0.8], [273, 180, 0.9],
  [415, 205, 0.8], [552, 170, 0.9],
];

function Stars({ fill }) {
  return STAR_SPOTS.map(([x, y, r], i) => (
    <circle key={i} cx={x} cy={y} r={r * 1.6} fill={fill} className={fill ? undefined : 'fb-star-dot'} />
  ));
}

function Moon({ cx = 548, cy = 62, size = 54, fill, full }) {
  if (full) return <circle cx={cx} cy={cy} r={size / 2} fill={fill} />;
  const k = size / 60;
  return (
    <g transform={`translate(${cx - 30 * k} ${cy - 30 * k}) scale(${k})`}>
      <path d="M38 8a24 24 0 1 0 14 40A20 20 0 0 1 38 8z" fill={fill} className={fill ? undefined : 'fb-moon-shape'} />
    </g>
  );
}

function Sun({ cx = 548, cy = 66, r = 30, colour = '#f5b82e' }) {
  return (
    <g>
      {Array.from({ length: 12 }, (_, i) => {
        const a = (i / 12) * Math.PI * 2;
        return (
          <line
            key={i}
            x1={cx + Math.cos(a) * r * 1.3}
            y1={cy + Math.sin(a) * r * 1.3}
            x2={cx + Math.cos(a) * r * 1.7}
            y2={cy + Math.sin(a) * r * 1.7}
            stroke={colour}
            strokeWidth={4}
            strokeLinecap="round"
          />
        );
      })}
      <circle cx={cx} cy={cy} r={r} fill={colour} />
    </g>
  );
}

function Cloud({ x, y, s = 40, colour = '#9fb4d6' }) {
  return (
    <g fill={colour}>
      <circle cx={x} cy={y} r={s * 0.5} />
      <circle cx={x + s * 0.5} cy={y + s * 0.1} r={s * 0.38} />
      <circle cx={x - s * 0.5} cy={y + s * 0.12} r={s * 0.34} />
      <rect x={x - s * 0.8} y={y + s * 0.05} width={s * 1.6} height={s * 0.38} rx={s * 0.19} />
    </g>
  );
}

function Birds({ x, y, colour = '#4a5568' }) {
  return (
    <g fill="none" stroke={colour} strokeWidth={2.5} strokeLinecap="round">
      <path d={`M${x} ${y} q8 -8 16 0 q8 -8 16 0`} />
      <path d={`M${x + 44} ${y - 16} q6 -6 12 0 q6 -6 12 0`} />
      <path d={`M${x + 24} ${y + 18} q5 -5 10 0 q5 -5 10 0`} />
    </g>
  );
}

function RoundTree({ x, base, h, canopy, dots, trunk = '#7a4b2a' }) {
  return (
    <g>
      <rect x={x - h * 0.05} y={base - h * 0.45} width={h * 0.1} height={h * 0.47} fill={trunk} />
      <g fill={canopy}>
        <circle cx={x} cy={base - h * 0.68} r={h * 0.26} />
        <circle cx={x - h * 0.2} cy={base - h * 0.55} r={h * 0.2} />
        <circle cx={x + h * 0.2} cy={base - h * 0.55} r={h * 0.2} />
        <circle cx={x} cy={base - h * 0.88} r={h * 0.17} />
      </g>
      {dots && [[-0.12, 0.75], [0.1, 0.62], [-0.22, 0.5], [0.24, 0.52], [0.02, 0.9], [-0.05, 0.58], [0.16, 0.8]].map(([dx, dy], i) => (
        <circle key={i} cx={x + dx * h} cy={base - dy * h} r={h * 0.035} fill={dots} />
      ))}
    </g>
  );
}

function BareTree({ x, base, h, colour = '#4a3b33', snow }) {
  const w = h * 0.026;
  const branches = [
    [0, 0.34, -0.28, 0.62], [0, 0.44, 0.3, 0.72], [0, 0.58, -0.16, 0.92], [0, 0.58, 0.13, 0.96],
    [-0.14, 0.48, -0.3, 0.46], [0.15, 0.58, 0.32, 0.56], [-0.08, 0.76, -0.24, 0.82],
  ];
  return (
    <g>
      <path d={`M${x - h * 0.045} ${base} L${x - h * 0.02} ${base - h * 0.62} L${x + h * 0.02} ${base - h * 0.62} L${x + h * 0.045} ${base} Z`} fill={colour} />
      <g stroke={colour} strokeWidth={w} strokeLinecap="round">
        {branches.map(([x1, y1, x2, y2], i) => (
          <line key={i} x1={x + x1 * h} y1={base - y1 * h} x2={x + x2 * h} y2={base - y2 * h} />
        ))}
      </g>
      {snow && branches.map(([, , x2, y2], i) => (
        <ellipse key={i} cx={x + x2 * h} cy={base - y2 * h - w * 0.6} rx={w * 2.2} ry={w * 0.9} fill={snow} />
      ))}
    </g>
  );
}

function Flower({ x, base, h, colour, centre = '#f5b82e' }) {
  const cy = base - h;
  return (
    <g>
      <line x1={x} y1={base} x2={x} y2={cy} stroke="#3f8f4f" strokeWidth={2.5} />
      {Array.from({ length: 5 }, (_, i) => {
        const a = (i / 5) * Math.PI * 2;
        return <circle key={i} cx={x + Math.cos(a) * h * 0.13} cy={cy + Math.sin(a) * h * 0.13} r={h * 0.11} fill={colour} />;
      })}
      <circle cx={x} cy={cy} r={h * 0.08} fill={centre} />
    </g>
  );
}

function Tulip({ x, base, h, colour }) {
  return (
    <g>
      <line x1={x} y1={base} x2={x} y2={base - h * 0.82} stroke="#3f8f4f" strokeWidth={2.5} />
      <path d={`M${x} ${base - h * 0.3} q${-h * 0.22} ${-h * 0.05} ${-h * 0.26} ${-h * 0.3} q${h * 0.2} ${h * 0.02} ${h * 0.26} ${h * 0.24} z`} fill="#3f8f4f" />
      <path
        d={`M${x - h * 0.13} ${base - h * 0.85} Q${x - h * 0.15} ${base - h * 1.08} ${x - h * 0.06} ${base - h * 1.02} L${x} ${base - h * 1.1} L${x + h * 0.06} ${base - h * 1.02} Q${x + h * 0.15} ${base - h * 1.08} ${x + h * 0.13} ${base - h * 0.85} Q${x} ${base - h * 0.72} ${x - h * 0.13} ${base - h * 0.85} Z`}
        fill={colour}
      />
    </g>
  );
}

function Pumpkin({ x, base, r, face }) {
  return (
    <g>
      <ellipse cx={x - r * 0.42} cy={base - r * 0.75} rx={r * 0.55} ry={r * 0.75} fill="#d9661a" />
      <ellipse cx={x + r * 0.42} cy={base - r * 0.75} rx={r * 0.55} ry={r * 0.75} fill="#d9661a" />
      <ellipse cx={x} cy={base - r * 0.78} rx={r * 0.58} ry={r * 0.8} fill="#e8761e" />
      <rect x={x - r * 0.08} y={base - r * 1.72} width={r * 0.16} height={r * 0.22} rx={r * 0.05} fill="#4d7c2f" />
      {face && (
        <g fill="#4a2a0c">
          <path d={`M${x - r * 0.42} ${base - r * 0.98} l${r * 0.16} ${-r * 0.24} l${r * 0.16} ${r * 0.24} z`} />
          <path d={`M${x + r * 0.1} ${base - r * 0.98} l${r * 0.16} ${-r * 0.24} l${r * 0.16} ${r * 0.24} z`} />
          <path d={`M${x - r * 0.5} ${base - r * 0.62} l${r * 0.25} ${r * 0.16} l${r * 0.25} ${-r * 0.1} l${r * 0.25} ${r * 0.1} l${r * 0.25} ${-r * 0.16} l${-r * 0.1} ${r * 0.3} l${-r * 0.8} 0 z`} />
        </g>
      )}
    </g>
  );
}

function Bat({ x, y, s = 20, colour = '#3b2a4d' }) {
  return (
    <path
      fill={colour}
      d={`M${x} ${y} C${x - 0.3 * s} ${y - 0.4 * s} ${x - 0.7 * s} ${y - 0.5 * s} ${x - s} ${y - 0.1 * s} C${x - 0.75 * s} ${y - 0.15 * s} ${x - 0.6 * s} ${y + 0.05 * s} ${x - 0.5 * s} ${y + 0.2 * s} C${x - 0.35 * s} ${y + 0.05 * s} ${x - 0.15 * s} ${y + 0.1 * s} ${x} ${y + 0.25 * s} C${x + 0.15 * s} ${y + 0.1 * s} ${x + 0.35 * s} ${y + 0.05 * s} ${x + 0.5 * s} ${y + 0.2 * s} C${x + 0.6 * s} ${y + 0.05 * s} ${x + 0.75 * s} ${y - 0.15 * s} ${x + s} ${y - 0.1 * s} C${x + 0.7 * s} ${y - 0.5 * s} ${x + 0.3 * s} ${y - 0.4 * s} ${x} ${y} Z`}
    />
  );
}

function Gravestone({ x, base, w = 34, h = 46 }) {
  return (
    <path fill="#7d8597" d={`M${x - w / 2} ${base} L${x - w / 2} ${base - h + w / 2} A${w / 2} ${w / 2} 0 0 1 ${x + w / 2} ${base - h + w / 2} L${x + w / 2} ${base} Z`} />
  );
}

function heartPath(x, y, s) {
  return `M${x} ${y + s * 0.6} C${x - s * 1.1} ${y - s * 0.1} ${x - s * 0.5} ${y - s * 0.9} ${x} ${y - s * 0.35} C${x + s * 0.5} ${y - s * 0.9} ${x + s * 1.1} ${y - s * 0.1} ${x} ${y + s * 0.6} Z`;
}

function HeartBalloon({ x, y, s, colour, base }) {
  return (
    <g>
      <path d={`M${x} ${y + s * 0.6} Q${x + s * 0.4} ${(y + base) / 2} ${x + s * 0.1} ${base}`} fill="none" stroke="#9aa3b2" strokeWidth={1.5} />
      <path d={heartPath(x, y, s)} fill={colour} />
    </g>
  );
}

function Shamrock({ x, y, s, colour = '#2fa36b' }) {
  return (
    <g fill={colour}>
      <line x1={x} y1={y + s * 0.1} x2={x + s * 0.18} y2={y + s * 0.95} stroke={colour} strokeWidth={s * 0.12} strokeLinecap="round" />
      <circle cx={x} cy={y - s * 0.42} r={s * 0.38} />
      <circle cx={x - s * 0.4} cy={y + s * 0.14} r={s * 0.38} />
      <circle cx={x + s * 0.4} cy={y + s * 0.14} r={s * 0.38} />
    </g>
  );
}

function Rainbow({ cx = 470, cy = 230, r = 170 }) {
  const colours = ['#e5484d', '#f59e0b', '#f5d02e', '#2fa36b', '#3b82f6', '#8b5cf6'];
  return (
    <g fill="none" strokeWidth={11}>
      {colours.map((c, i) => {
        const ri = r - i * 11;
        return <path key={c} d={`M${cx - ri} ${cy} A${ri} ${ri} 0 0 1 ${cx + ri} ${cy}`} stroke={c} />;
      })}
    </g>
  );
}

function PotOfGold({ x, base }) {
  return (
    <g>
      {[[-18, 50], [-6, 54], [6, 52], [18, 49], [-12, 58], [0, 61], [12, 57]].map(([dx, dy], i) => (
        <circle key={i} cx={x + dx} cy={base - dy} r={8} fill="#f5b82e" />
      ))}
      <path d={`M${x - 32} ${base - 40} Q${x - 40} ${base} ${x - 18} ${base} L${x + 18} ${base} Q${x + 40} ${base} ${x + 32} ${base - 40} Z`} fill="#2b2f3a" />
      <rect x={x - 36} y={base - 46} width={72} height={9} rx={4.5} fill="#2b2f3a" />
    </g>
  );
}

function Egg({ x, base, w = 22, h = 30, colour, stripe }) {
  const cy = base - h / 2;
  return (
    <g>
      <ellipse cx={x} cy={cy} rx={w / 2} ry={h / 2} fill={colour} />
      {stripe && (
        <path
          d={`M${x - w / 2 + 1} ${cy} l${w / 8} -4 l${w / 8} 4 l${w / 8} -4 l${w / 8} 4 l${w / 8} -4 l${w / 8} 4 l${w / 8} -4 l${w / 8 - 2} 4`}
          fill="none"
          stroke={stripe}
          strokeWidth={2.2}
        />
      )}
    </g>
  );
}

function Bunny({ x, base, colour = '#cdbfb2' }) {
  return (
    <g fill={colour}>
      <ellipse cx={x + 18} cy={base - 70} rx={5} ry={16} transform={`rotate(-12 ${x + 18} ${base - 70})`} />
      <ellipse cx={x + 29} cy={base - 69} rx={5} ry={15} transform={`rotate(14 ${x + 29} ${base - 69})`} />
      <ellipse cx={x} cy={base - 22} rx={27} ry={22} />
      <circle cx={x + 22} cy={base - 46} r={14} />
      <circle cx={x - 27} cy={base - 26} r={7} fill="#ffffff" />
      <circle cx={x + 27} cy={base - 49} r={1.8} fill="#2b2f3a" />
    </g>
  );
}

function Poppy({ x, base, h }) {
  const cy = base - h;
  return (
    <g>
      <path d={`M${x} ${base} Q${x - h * 0.08} ${base - h * 0.5} ${x} ${cy}`} fill="none" stroke="#4d6b3a" strokeWidth={2.2} />
      {[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([dx, dy], i) => (
        <circle key={i} cx={x + dx * h * 0.09} cy={cy + dy * h * 0.07} r={h * 0.13} fill="#c8102e" />
      ))}
      <circle cx={x} cy={cy} r={h * 0.06} fill="#1f1f1f" />
    </g>
  );
}

// A city skyline along the bottom of a layer, with a clock tower if asked.
const BUILDINGS = [[0, 70, 46], [50, 96, 40], [94, 58, 52], [150, 120, 34], [188, 82, 48], [240, 104, 42], [286, 66, 50], [340, 130, 36], [380, 88, 44], [428, 110, 40], [472, 74, 48]];

function Skyline({ width, base, colour = '#5b6b8c', tower }) {
  return (
    <g fill={colour}>
      {BUILDINGS.filter(([x]) => x < width).map(([x, h, w], i) => (
        <rect key={i} x={x} y={base - h} width={Math.min(w, width - x)} height={h} />
      ))}
      {tower && (
        <g>
          <rect x={tower - 14} y={base - 190} width={28} height={190} />
          <path d={`M${tower - 16} ${base - 190} L${tower} ${base - 228} L${tower + 16} ${base - 190} Z`} />
          <circle cx={tower} cy={base - 168} r={9} fill="#f5d02e" />
        </g>
      )}
    </g>
  );
}

function Bonfire({ x, base }) {
  return (
    <g>
      <rect x={x - 48} y={base - 12} width={96} height={10} rx={5} fill="#6b3f1f" transform={`rotate(-14 ${x} ${base - 7})`} />
      <rect x={x - 48} y={base - 12} width={96} height={10} rx={5} fill="#7a4b2a" transform={`rotate(14 ${x} ${base - 7})`} />
      <path d={`M${x} ${base - 8} C${x - 40} ${base - 30} ${x - 16} ${base - 76} ${x - 2} ${base - 116} C${x + 8} ${base - 82} ${x + 44} ${base - 50} ${x} ${base - 8} Z`} fill="#ff7a1a" />
      <path d={`M${x - 22} ${base - 10} C${x - 44} ${base - 26} ${x - 34} ${base - 52} ${x - 28} ${base - 70} C${x - 18} ${base - 48} ${x - 4} ${base - 30} ${x - 22} ${base - 10} Z`} fill="#ff9a2e" />
      <path d={`M${x} ${base - 10} C${x - 18} ${base - 24} ${x - 8} ${base - 52} ${x} ${base - 72} C${x + 6} ${base - 50} ${x + 20} ${base - 30} ${x} ${base - 10} Z`} fill="#ffd23c" />
    </g>
  );
}

// ---------- Christmas pieces (coloured by CSS, so they follow dark mode) ----------

const TREE_BULBS = ['#e5484d', '#f5b82e', '#2fa36b', '#3b82f6', '#f5b82e'];

function PineTree({ x, base, height, star }) {
  const w = height * 0.62;
  const tiers = [0, 0.3, 0.56];
  return (
    <g>
      <rect x={x - height * 0.045} y={base - height * 0.12} width={height * 0.09} height={height * 0.14} className="fb-trunk" />
      {tiers.map((t, i) => {
        const top = base - height + t * height;
        const bottom = base - height * 0.1 - (2 - i) * height * 0.16;
        const half = (w / 2) * (0.62 + i * 0.19);
        return (
          <g key={i}>
            <path d={`M${x} ${top} L${x + half} ${bottom} L${x - half} ${bottom} Z`} className="fb-tree" />
            <path d={`M${x - half} ${bottom} Q${x - half / 2} ${bottom - 5} ${x} ${bottom - 2} Q${x + half / 2} ${bottom - 6} ${x + half} ${bottom} Z`} className="fb-snow" />
          </g>
        );
      })}
      {star && (
        <path d={`M${x} ${base - height - 13} l3.2 6.6 7.2 1 -5.2 5 1.3 7.2 -6.5 -3.4 -6.5 3.4 1.3 -7.2 -5.2 -5 7.2 -1 z`} className="fb-star" />
      )}
    </g>
  );
}

// A loop of bulbs across each tier of a <PineTree> with the same measurements.
function TreeLights({ x, base, height, seed = 0 }) {
  const w = height * 0.62;
  const bulbs = [];
  [0, 0.3, 0.56].forEach((t, i) => {
    const top = base - height + t * height;
    const bottom = base - height * 0.1 - (2 - i) * height * 0.16;
    const half = (w / 2) * (0.62 + i * 0.19);
    const y0 = bottom - (bottom - top) * 0.32;
    const span = half * 0.68 * 0.92;
    const count = Math.max(3, Math.round(span / 7));
    for (let k = 0; k < count; k++) {
      const f = k / (count - 1);
      bulbs.push({
        cx: x - span + f * span * 2,
        cy: y0 + Math.sin(f * Math.PI) * Math.min(5, height * 0.03),
        colour: TREE_BULBS[(k + i + seed) % TREE_BULBS.length],
        delay: ((k * 0.9 + i * 1.7 + seed * 0.6) % 4).toFixed(2),
      });
    }
  });
  const r = Math.max(1.6, height * 0.014);
  return bulbs.map((b, i) => (
    <circle key={i} cx={b.cx} cy={b.cy} r={r} className="fb-bulb" style={{ fill: b.colour, animationDelay: `${b.delay}s` }} />
  ));
}

function Snowman({ x, base }) {
  return (
    <g>
      <circle cx={x} cy={base - 22} r={24} className="fb-snowman" />
      <circle cx={x} cy={base - 60} r={17} className="fb-snowman" />
      <circle cx={x} cy={base - 88} r={12} className="fb-snowman" />
      <rect x={x - 13} y={base - 101} width={26} height={3.5} rx={1} className="fb-hat" />
      <rect x={x - 8} y={base - 114} width={16} height={14} rx={1.5} className="fb-hat" />
      <path d={`M${x - 13} ${base - 76} Q${x} ${base - 71} ${x + 13} ${base - 76} L${x + 13} ${base - 72} Q${x} ${base - 67} ${x - 13} ${base - 72} Z M${x + 6} ${base - 73} l5 14 -6 1 -3 -13 z`} className="fb-scarf" />
      <path d={`M${x + 1} ${base - 88} l11 2.5 -11 2 z`} className="fb-nose" />
      <circle cx={x - 4} cy={base - 92} r={1.6} className="fb-hat" />
      <circle cx={x + 4} cy={base - 92} r={1.6} className="fb-hat" />
      <circle cx={x} cy={base - 62} r={1.8} className="fb-hat" />
      <circle cx={x} cy={base - 52} r={1.8} className="fb-hat" />
      <path d={`M${x - 15} ${base - 64} l-22 -12 M${x - 30} ${base - 72} l-3 -7 M${x + 15} ${base - 64} l22 -10 M${x + 31} ${base - 71} l4 -6`} className="fb-arm" />
    </g>
  );
}

// ---------- the scenes ----------
// Each returns { sky, left, right, glowLeft, glowRight, bank }. `bank` is the
// colour of the strip along the bottom; leave it out to use the CSS snow colour.

export const SCENES = {
  christmas: () => ({
    sky: <><Stars /><Moon /></>,
    left: (
      <>
        <PineTree x={52} base={204} height={110} />
        <Snowman x={150} base={206} />
        <PineTree x={238} base={208} height={76} />
        <path d={LEFT_GROUND} className="fb-ground" />
      </>
    ),
    glowLeft: <><TreeLights x={52} base={204} height={110} seed={1} /><TreeLights x={238} base={208} height={76} seed={3} /></>,
    right: (
      <>
        <PineTree x={300} base={262} height={190} star />
        <PineTree x={410} base={270} height={128} />
        <PineTree x={208} base={274} height={96} />
        <PineTree x={480} base={276} height={78} />
        <path d={RIGHT_GROUND} className="fb-ground" />
      </>
    ),
    glowRight: (
      <>
        <TreeLights x={300} base={262} height={190} />
        <TreeLights x={410} base={270} height={128} seed={2} />
        <TreeLights x={208} base={274} height={96} seed={4} />
        <TreeLights x={480} base={276} height={78} seed={1} />
      </>
    ),
  }),

  newyear: () => ({
    sky: <Stars fill="#9fb4d6" />,
    left: <><Skyline width={300} base={220} /><path d={LEFT_GROUND} fill="#7f8db0" /></>,
    right: <><Skyline width={520} base={300} tower={300} /><path d={RIGHT_GROUND} fill="#7f8db0" /></>,
    bank: '#7f8db0',
  }),

  valentines: () => ({
    sky: (
      <>
        <path d={heartPath(560, 60, 26)} fill="#f06292" />
        <path d={heartPath(500, 110, 16)} fill="#e5484d" />
        <path d={heartPath(430, 50, 12)} fill="#f48fb1" />
      </>
    ),
    left: (
      <>
        <path d={heartPath(70, 150, 30)} fill="#e5484d" />
        <path d={heartPath(150, 172, 20)} fill="#f48fb1" />
        <path d={heartPath(230, 160, 24)} fill="#d81b60" />
        <path d={LEFT_GROUND} fill="#f8bbd0" />
      </>
    ),
    right: (
      <>
        <HeartBalloon x={290} y={110} s={44} colour="#e5484d" base={262} />
        <HeartBalloon x={380} y={150} s={32} colour="#f06292" base={266} />
        <HeartBalloon x={210} y={160} s={26} colour="#f48fb1" base={270} />
        <HeartBalloon x={460} y={130} s={28} colour="#d81b60" base={262} />
        <path d={RIGHT_GROUND} fill="#f8bbd0" />
      </>
    ),
    bank: '#f8bbd0',
  }),

  stpatricks: () => ({
    sky: <Rainbow />,
    left: (
      <>
        <Shamrock x={50} y={168} s={30} />
        <Shamrock x={120} y={182} s={22} colour="#1f8a4c" />
        <Shamrock x={190} y={172} s={26} colour="#4cc47f" />
        <Shamrock x={255} y={186} s={18} />
        <path d={LEFT_GROUND} fill="#6fbf73" />
      </>
    ),
    right: (
      <>
        <PotOfGold x={320} base={264} />
        <Shamrock x={210} y={228} s={30} />
        <Shamrock x={420} y={222} s={26} colour="#1f8a4c" />
        <Shamrock x={480} y={232} s={20} colour="#4cc47f" />
        <path d={RIGHT_GROUND} fill="#6fbf73" />
      </>
    ),
    bank: '#6fbf73',
  }),

  easter: () => ({
    sky: <><Sun /><Cloud x={420} y={70} s={48} /></>,
    left: (
      <>
        <Tulip x={40} base={204} h={70} colour="#f48fb1" />
        <Tulip x={66} base={206} h={56} colour="#fff176" />
        <Egg x={120} base={204} colour="#b3e5fc" stripe="#f48fb1" />
        <Egg x={150} base={206} w={18} h={24} colour="#fff59d" stripe="#81c784" />
        <Tulip x={210} base={206} h={64} colour="#ce93d8" />
        <Egg x={250} base={204} colour="#f8bbd0" stripe="#64b5f6" />
        <path d={LEFT_GROUND} fill="#9ccc65" />
      </>
    ),
    right: (
      <>
        <Bunny x={300} base={266} />
        <Egg x={210} base={272} w={26} h={34} colour="#d1c4e9" stripe="#ffb74d" />
        <Egg x={390} base={268} colour="#c5e1a5" stripe="#f06292" />
        <Flower x={440} base={262} h={50} colour="#f8bbd0" />
        <Flower x={480} base={258} h={38} colour="#fff59d" centre="#f48fb1" />
        <path d={RIGHT_GROUND} fill="#9ccc65" />
      </>
    ),
    bank: '#9ccc65',
  }),

  halloween: () => ({
    sky: (
      <>
        <Moon full cx={540} cy={80} size={92} fill="#f5b82e" />
        <Stars fill="#9fb4d6" />
        <Bat x={420} y={70} s={22} />
        <Bat x={470} y={130} s={16} />
        <Bat x={360} y={110} s={13} />
      </>
    ),
    left: (
      <>
        <Gravestone x={60} base={206} />
        <Pumpkin x={130} base={206} r={30} face />
        <Pumpkin x={200} base={208} r={20} />
        <Gravestone x={262} base={206} w={26} h={36} />
        <path d={LEFT_GROUND} fill="#5b4a6e" />
      </>
    ),
    right: (
      <>
        <BareTree x={320} base={270} h={230} colour="#3b2f3f" />
        <Pumpkin x={200} base={276} r={38} face />
        <Pumpkin x={430} base={270} r={28} face />
        <Pumpkin x={490} base={268} r={18} />
        <path d={RIGHT_GROUND} fill="#5b4a6e" />
      </>
    ),
    bank: '#5b4a6e',
  }),

  bonfire: () => ({
    sky: <Stars fill="#9fb4d6" />,
    left: <><Skyline width={300} base={220} colour="#4a5568" /><path d={LEFT_GROUND} fill="#4b5a44" /></>,
    right: (
      <>
        <Skyline width={520} base={300} colour="#4a5568" />
        <Bonfire x={300} base={264} />
        <path d={RIGHT_GROUND} fill="#4b5a44" />
      </>
    ),
    bank: '#4b5a44',
  }),

  // Kept deliberately quiet: a poppy field, no lights or fireworks.
  remembrance: () => ({
    left: (
      <>
        {[[30, 46], [62, 60], [96, 40], [130, 54], [166, 44], [200, 62], [236, 48], [270, 40]].map(([x, h], i) => (
          <Poppy key={i} x={x} base={206} h={h} />
        ))}
        <path d={LEFT_GROUND} fill="#7a9a5a" />
      </>
    ),
    right: (
      <>
        {[[200, 60], [240, 76], [280, 54], [320, 84], [360, 62], [400, 74], [440, 56], [480, 70]].map(([x, h], i) => (
          <Poppy key={i} x={x} base={270} h={h} />
        ))}
        <path d={RIGHT_GROUND} fill="#7a9a5a" />
      </>
    ),
    bank: '#7a9a5a',
  }),

  winter: () => ({
    sky: <><Stars /><Moon /></>,
    left: (
      <>
        <BareTree x={70} base={206} h={140} colour="#5a4a42" snow="#ffffff" />
        <BareTree x={210} base={208} h={96} colour="#5a4a42" snow="#ffffff" />
        <path d={LEFT_GROUND} className="fb-ground" />
      </>
    ),
    right: (
      <>
        <BareTree x={300} base={270} h={230} colour="#5a4a42" snow="#ffffff" />
        <BareTree x={430} base={272} h={150} colour="#5a4a42" snow="#ffffff" />
        <path d={RIGHT_GROUND} className="fb-ground" />
      </>
    ),
  }),

  spring: () => ({
    sky: <><Sun /><Cloud x={430} y={80} s={44} /><Birds x={330} y={70} /></>,
    left: (
      <>
        <Tulip x={40} base={204} h={70} colour="#f06292" />
        <Tulip x={70} base={206} h={56} colour="#fff176" />
        <Tulip x={100} base={204} h={64} colour="#ce93d8" />
        <Flower x={160} base={204} h={44} colour="#ffffff" />
        <Tulip x={220} base={206} h={66} colour="#ff8a65" />
        <Tulip x={252} base={204} h={52} colour="#f06292" />
        <path d={LEFT_GROUND} fill="#8bc34a" />
      </>
    ),
    right: (
      <>
        <RoundTree x={320} base={268} h={230} canopy="#f8bbd0" dots="#f06292" />
        <RoundTree x={450} base={270} h={150} canopy="#a5d6a7" dots="#ffffff" />
        <Flower x={200} base={274} h={48} colour="#f48fb1" />
        <path d={RIGHT_GROUND} fill="#8bc34a" />
      </>
    ),
    bank: '#8bc34a',
  }),

  summer: () => ({
    sky: <><Sun r={36} /><Cloud x={400} y={90} s={50} /><Cloud x={260} y={50} s={34} /></>,
    left: (
      <>
        <Flower x={40} base={204} h={46} colour="#ffffff" />
        <Flower x={80} base={206} h={56} colour="#f5d02e" centre="#8d5524" />
        <Flower x={130} base={204} h={40} colour="#f48fb1" />
        <Flower x={190} base={206} h={60} colour="#f5d02e" centre="#8d5524" />
        <Flower x={245} base={204} h={44} colour="#ffffff" />
        <path d={LEFT_GROUND} fill="#7cb342" />
      </>
    ),
    right: (
      <>
        <RoundTree x={310} base={268} h={240} canopy="#4caf50" />
        <RoundTree x={450} base={272} h={160} canopy="#66bb6a" />
        <Flower x={200} base={276} h={50} colour="#f5d02e" centre="#8d5524" />
        <path d={RIGHT_GROUND} fill="#7cb342" />
      </>
    ),
    bank: '#7cb342',
  }),

  autumn: () => ({
    sky: <><Cloud x={430} y={80} s={46} /><Birds x={300} y={80} /></>,
    left: (
      <>
        <RoundTree x={70} base={206} h={150} canopy="#e07b39" />
        <Pumpkin x={170} base={206} r={22} />
        <Pumpkin x={210} base={208} r={15} />
        <path d={LEFT_GROUND} fill="#c98a3c" />
      </>
    ),
    right: (
      <>
        <RoundTree x={300} base={268} h={240} canopy="#d35400" />
        <RoundTree x={440} base={272} h={170} canopy="#e5a823" />
        <RoundTree x={200} base={276} h={110} canopy="#b91c1c" />
        <path d={RIGHT_GROUND} fill="#c98a3c" />
      </>
    ),
    bank: '#c98a3c',
  }),
};
