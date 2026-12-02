// App Store featuring art for MyDeen: a night sky over hills and the masjid with its windows lit, and
// the icon's crescent and star in gold. Header 3840x1646, search 3840x2560.
//   node scripts/appstore-art.js <out folder>
const sharp = require('sharp');
const path = require('path');
const fs = require('fs');

const out = process.argv[2] || 'builds/appstore';
fs.mkdirSync(out, { recursive: true });

const MOSQUE =
  'M0 318 H390 V340 H0 Z M18 318 V298 H128 V318 Z M48 298 C48 280 60 270 73 268 C86 270 98 280 98 298 Z M72 268 V258 H74 V268 Z M140 318 V256 H147 V318 Z M138 262 H149 V265 H138 Z M140 256 L143.5 242 L147 256 Z M226 318 V284 H340 V318 Z M246 284 V277 H318 V284 Z M248 277 C248 247 266 233 282 230 C298 233 316 247 316 277 Z M281 230 V214 H283 V230 Z M212 318 V230 H222 V318 Z M209 264 H225 V268 H209 Z M212 230 L217 210 L222 230 Z M346 318 V238 H356 V318 Z M343 270 H359 V274 H343 Z M346 238 L351 220 L356 238 Z M362 318 V300 H390 V318 Z M364 300 C364 290 370 284 377 283 C384 284 390 290 390 300 Z';
const WINDOWS = `<path d="M239.5 310 V300.5 A3.5 3.5 0 0 1 246.5 300.5 V310 Z"/><path d="M259.5 310 V300.5 A3.5 3.5 0 0 1 266.5 300.5 V310 Z"/><path d="M279.5 310 V300.5 A3.5 3.5 0 0 1 286.5 300.5 V310 Z"/><path d="M299.5 310 V300.5 A3.5 3.5 0 0 1 306.5 300.5 V310 Z"/><path d="M319.5 310 V300.5 A3.5 3.5 0 0 1 326.5 300.5 V310 Z"/><path d="M31 314 V307.0 A3.0 3.0 0 0 1 37 307.0 V314 Z"/><path d="M49 314 V307.0 A3.0 3.0 0 0 1 55 307.0 V314 Z"/><path d="M67 314 V307.0 A3.0 3.0 0 0 1 73 307.0 V314 Z"/><path d="M85 314 V307.0 A3.0 3.0 0 0 1 91 307.0 V314 Z"/><path d="M103 314 V307.0 A3.0 3.0 0 0 1 109 307.0 V314 Z"/><rect x="256.5" y="279" width="3" height="3" rx="1.5"/><rect x="268.5" y="279" width="3" height="3" rx="1.5"/><rect x="280.5" y="279" width="3" height="3" rx="1.5"/><rect x="292.5" y="279" width="3" height="3" rx="1.5"/><rect x="304.5" y="279" width="3" height="3" rx="1.5"/><rect x="215.5" y="244" width="3" height="7" rx="1.5"/><rect x="215.5" y="276" width="3" height="7" rx="1.5"/><rect x="349.5" y="250" width="3" height="7" rx="1.5"/><rect x="349.5" y="282" width="3" height="7" rx="1.5"/><rect x="142" y="276" width="3" height="6" rx="1.5"/>`;

// Stars at fixed spots (fractions of the width and of the sky's height), so every size matches.
const STARS = [
  [0.05, 0.12, 1.2], [0.09, 0.4, 0.8], [0.17, 0.08, 1], [0.26, 0.28, 0.7], [0.34, 0.06, 1.1], [0.41, 0.36, 0.8],
  [0.52, 0.14, 0.9], [0.58, 0.31, 0.7], [0.66, 0.07, 1.1], [0.71, 0.42, 0.8], [0.83, 0.26, 1], [0.9, 0.46, 0.7], [0.96, 0.1, 1],
];

// The crescent and star of the icon (a circle with a smaller one cut away, a five-pointed star).
function crescent(cx, cy, r) {
  const pts = [];
  const sx = cx + r * 0.55, sy = cy - r * 0.2, R = r * 0.34;
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? R * 0.4 : R;
    pts.push(`${(sx + rr * Math.cos(a)).toFixed(1)},${(sy + rr * Math.sin(a)).toFixed(1)}`);
  }
  return {
    defs: `<mask id="cut"><rect x="${cx - r * 2}" y="${cy - r * 2}" width="${r * 4}" height="${r * 4}" fill="#fff"/><circle cx="${cx + r * 0.42}" cy="${cy - r * 0.24}" r="${r * 0.8}" fill="#000"/></mask>`,
    body: `<g fill="#E0B157"><circle cx="${cx}" cy="${cy}" r="${r}" mask="url(#cut)"/><polygon points="${pts.join(' ')}"/></g>`,
  };
}

function scene(W, H, { moon }) {
  const horizon = H * 0.7; // where the far hills meet the sky
  const mosqueW = Math.min(W * 0.36, 1500);
  const s = mosqueW / 390;
  const mx = W * 0.62 - mosqueW / 2;
  const groundTop = H - H * 0.06;
  const my = groundTop - 318 * s;
  const ridge = (y0, amp, fill, phase) => {
    const pts = [];
    for (let i = 0; i <= 8; i++) {
      const x = (W * i) / 8;
      const y = y0 + Math.sin(i * 0.9 + phase) * amp + Math.cos(i * 1.7 + phase) * amp * 0.4;
      pts.push([x, y]);
    }
    let d = `M0 ${pts[0][1]}`;
    for (let i = 1; i < pts.length; i++) {
      const [px, py] = pts[i - 1];
      const [x, y] = pts[i];
      d += ` C${px + W / 24} ${py} ${x - W / 24} ${y} ${x} ${y}`;
    }
    return `<path d="${d} L${W} ${H} L0 ${H} Z" fill="${fill}"/>`;
  };
  const c = moon ? crescent(moon.x * W, moon.y * H, moon.r * H) : null;
  const stars = STARS.map(([x, y, r]) => `<circle cx="${x * W}" cy="${y * horizon}" r="${r * Math.max(3, W / 900)}" fill="#F4EEE2" opacity="${0.5 + r * 0.3}"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#0d0d20"/>
      <stop offset="0.4" stop-color="#1a1a34"/>
      <stop offset="0.54" stop-color="#24223f"/>
      <stop offset="0.62" stop-color="#3a3050"/>
      <stop offset="0.68" stop-color="#6a5260"/>
      <stop offset="0.73" stop-color="#a07d63"/>
    </linearGradient>
    ${c ? c.defs : ''}
  </defs>
  <rect width="${W}" height="${H}" fill="url(#sky)"/>
  ${stars}
  ${c ? c.body : ''}
  ${ridge(horizon, H * 0.018, '#38304f', 0.3)}
  ${ridge(horizon + H * 0.075, H * 0.014, '#2a253f', 1.4)}
  ${ridge(horizon + H * 0.145, H * 0.01, '#211d33', 2.2)}
  <g transform="translate(${mx} ${my}) scale(${s})">
    <path d="${MOSQUE}" fill="#15142a"/>
    <g fill="#E0B157" opacity="0.95">${WINDOWS}</g>
  </g>
  <rect x="0" y="${groundTop}" width="${W}" height="${H - groundTop}" fill="#15142a"/>
</svg>`;
}

(async () => {
  const jobs = [
    ['header.png', 3840, 1646, { moon: { x: 0.2, y: 0.36, r: 0.085 } }],
    ['header-base.png', 3840, 1646, {}],
    ['search.png', 3840, 2560, { moon: { x: 0.2, y: 0.3, r: 0.07 } }],
  ];
  for (const [name, W, H, opts] of jobs) {
    const file = path.join(out, name);
    await sharp(Buffer.from(scene(W, H, opts))).png().toFile(file);
    console.log(file);
  }
})();
