// Made-up practice videos for tests, "npm run demo" and the pictures in the README: a drawn player, trick and place. No real people or videos.
const who = {
  Mei: { skin: '#e8b996', hair: '#2a211f', top: '#b4506a', legs: '#2f3440', head: '<circle cx="45" cy="27.4" r="3.4"/><path d="M38.6 37.5a6.4 6.4 0 0 1 12.8 0q-3-4-6.4-3.8t-6.4 3.8z"/>' },
  Jun: { skin: '#d9a27c', hair: '#1d6f78', top: '#e8e6e0', legs: '#3b4a63', head: '<path d="M38.7 36a6.3 6.3 0 0 1 12.6 0zM50 34.4h6.4v1.7H50z"/>' },
  Noa: { skin: '#8d5a3c', hair: '#1c1715', top: '#d99a2b', legs: '#23262b', head: '<path d="M37.6 41q-2-10 7.4-11t7.4 11q-1.6-5.5-3.4-6.2-4 1.5-8 0-1.8.7-3.4 6.2z"/>' },
};
const where = {
  gym: '<path fill="#cfd6d8" d="M0 0h90v90H0z"/><path fill="#b9c3c6" d="M0 62h90v28H0z"/><path stroke="#a9b4b8" d="M15 0v62M37 0v62M59 0v62M81 0v62"/><path fill="#c08d5a" d="M0 90h90v30H0z"/><path stroke="#a87747" d="M0 99h90M0 110h90"/><path stroke="#f3efe6" stroke-width="1.6" d="M0 94l90 14"/>',
  park: '<path fill="#bcd9e8" d="M0 0h90v120H0z"/><path fill="#8fb78a" d="M0 74q26-13 52-5t38-3v54H0z"/><path fill="#6b4f3a" d="M76 48h4v30h-4z"/><circle cx="78" cy="40" r="15" fill="#5c8f63"/><circle cx="8" cy="66" r="9" fill="#6fa172"/><path fill="#79a873" d="M0 92h90v28H0z"/>',
  evening: '<path fill="#28304a" d="M0 0h90v120H0z"/><path fill="#1d2338" d="M0 34h24v62H0zM62 22h28v74H62z"/><path fill="#f0c56b" d="M5 42h4v5H5zM14 54h4v5h-4zM68 32h4v5h-4zM79 45h4v5h-4zM68 60h4v5h-4z"/><circle cx="30" cy="18" r="4.5" fill="#f5ecd2"/><path fill="#3b4258" d="M0 94h90v26H0z"/><ellipse cx="45" cy="106" rx="30" ry="6" fill="#59617a"/>',
  hall: '<path fill="#7d3b46" d="M0 0h90v94H0z"/><path stroke="#6a2f3a" stroke-width="3" d="M7 0v94M21 0v94M35 0v94M49 0v94M63 0v94M77 0v94"/><path fill="#51382f" d="M0 94h90v26H0z"/><ellipse cx="45" cy="106" rx="32" ry="7" fill="#7a5a49"/>',
  court: '<path fill="#e3cfae" d="M0 0h90v120H0z"/><path stroke="#cdb691" d="M0 20h90M0 38h90M0 56h90M0 74h90M22 0v92M68 0v92"/><path fill="#5b7fa3" d="M0 92h90v28H0z"/><path stroke="#eef2f5" stroke-width="1.3" d="M0 104h90M20 92l-9 28"/>',
};
// A trick: the hands, the tips of their sticks, the string between them and the diabolos (x, y, how far turned, color). "free" is a stick that was let go.
const [red, blue, green] = ['#e5484d', '#3b82d6', '#3fae6a'], easy = [[32, 60], [58, 60]], out = [[23, 49], [67, 49]];
const how = {
  low: { hands: easy, tips: out, string: 'M23 49L45 87L67 49', dia: [[45, 85, -8, red]] },
  toss: { hands: [[31, 50], [59, 50]], tips: [[19, 43], [71, 43]], string: 'M19 43Q45 49 71 43', dia: [[45, 11, 14, green]], move: 'M39.5 20v8M50.5 20v8' },
  shuffle: { hands: easy, tips: out, string: 'M23 49L36 86L67 49', dia: [[36, 84, -14, blue], [59, 70, 18, red]], move: 'M52 90q9-3 10-10' },
  sun: { hands: easy, tips: [[24, 46], [66, 52]], string: 'M24 46L64 88L66 52', dia: [[64, 86, 30, red], [24, 68, 30, blue]], move: 'M20 78Q29 96 52 94M71 78Q75 66 70 60' },
  free: { hands: [[29, 52], [58, 58]], tips: [null, [67, 48]], string: 'M67 48L47 80L25 86', dia: [[47, 79, -10, red]], free: [25, 86, 14, 93], move: 'M17 82Q20 68 32 66' },
  three: { hands: [[31, 57], [59, 57]], tips: [[20, 47], [70, 47]], string: 'M20 47L34 85L57 87L70 47', dia: [[33, 83, -16, blue], [58, 85, 14, green], [68, 28, 24, red]], move: 'M74 38q3 8 0 16' },
  vertax: { hands: [[33, 62], [59, 56]], tips: [[27, 74], [70, 50]], string: 'M27 74L46 88L70 50', dia: [[46, 88, 78, blue]], move: 'M30 95q16 9 32-1' },
  elevator: { hands: [[58, 38], [57, 62]], tips: [[70, 24], [70, 74]], string: 'M70 24V74', dia: [[70, 47, 90, green]], move: 'M79 58V44M76.5 47L79 43.5L81.5 47' },
};
const pick = (all, n) => Object.keys(all)[Math.floor(n) % Object.keys(all).length];

/** One picture. Without a look, the number decides who, where and what. */
export function scene(n, { by = pick(who, n / 7), place = pick(where, n), trick = pick(how, n / 3) } = {}) {
  const p = who[by] ?? who.Mei, t = how[trick], line = (d, color, width) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;
  const arm = ([x, y], side) => line(`M${45 + side * 5} 47Q${(45 + side * 5 + x) / 2 + side * 3} ${Math.max(47, y) - 1} ${x} ${y}`, p.skin, 3.2);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 90 120" preserveAspectRatio="xMidYMid slice">${where[place]}<ellipse cx="45" cy="106" rx="14" ry="2.6" fill="#000" opacity=".18"/><g${n % 2 ? ' transform="matrix(-1 0 0 1 90 0)"' : ''}>
    ${line('M42.5 68L39.5 103M47.5 68L51 103', p.legs, 5)}<path fill="${p.top}" d="M38.5 47.5q0-3 3-3h7q3 0 3 3l-1 23h-11z"/>${arm(t.hands[0], -1)}${arm(t.hands[1], 1)}<path fill="${p.skin}" d="M43.3 40h3.4v5.5h-3.4z"/><circle cx="45" cy="37" r="5.8" fill="${p.skin}"/><g fill="${p.hair}">${p.head}</g>
    ${line(t.string, '#fff', 0.8)}${t.tips.map((tip, i) => tip && line(`M${t.hands[i]}L${tip}`, '#f6e7b8', 1.9)).filter(Boolean).join('')}${t.free ? line(`M${t.free.slice(0, 2)}L${t.free.slice(2)}`, '#f6e7b8', 1.9) : ''}${t.move ? `<g opacity=".65">${line(t.move, '#fff', 1)}</g>` : ''}
    ${t.dia.map(([x, y, turn, color]) => `<g transform="translate(${x} ${y}) rotate(${turn})"><path fill="${color}" d="M-7.5-5.6Q-2-4.5-1.3-1v2Q-2 4.5-7.5 5.6zM7.5-5.6Q2-4.5 1.3-1v2Q2 4.5 7.5 5.6z"/><path stroke="#fff" stroke-opacity=".55" stroke-width="1.1" d="M-7.5-5.6v11.2M7.5-5.6v11.2"/><path stroke="#24262a" stroke-width="2.4" d="M-1.7 0h3.4"/></g>`).join('')}</g></svg>`;
}

/** Every trick, player and place, to look at: node test/scenes.js > scenes.html */
if (import.meta.filename === process.argv[1]) console.log(`<body style="margin:12px;display:grid;grid-template-columns:repeat(8,130px);gap:12px">${Object.keys(how).flatMap((trick, i) => Object.keys(who).map((by, k) => scene(i + k, { by, trick, place: Object.keys(where)[(i + k * 2) % 5] }))).join('')}`);
