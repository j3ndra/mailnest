import { writeFileSync } from 'node:fs';
const GRAD = { type: 'linearGradient', stops: ['#6d5efc', '#c15cff'], from: [0, 0], to: [1, 1] };
const WHITE = '#ffffff';

// Icon geometry is defined in a 512x512 box; s scales it, (ox,oy) offsets it.
function icon(s, ox, oy, withBg = true) {
  const P = (x, y) => `${(ox + x * s).toFixed(2)} ${(oy + y * s).toFixed(2)}`;
  const q = (x1, y1, cx, cy, x2, y2) => `M ${P(x1, y1)} Q ${P(cx, cy)} ${P(x2, y2)}`;
  const sw = (w) => +(w * s).toFixed(2);
  const kids = [];
  if (withBg) kids.push({ type: 'rectangle', name: 'Background', x: ox, y: oy, width: 512 * s, height: 512 * s,
    props: { cornerRadius: 118 * s, cornerSmoothing: 0.6, fills: [GRAD] } });
  // Envelope (bottom is tucked behind the nest)
  kids.push({ type: 'rectangle', name: 'Envelope', x: ox + 118 * s, y: oy + 100 * s, width: 276 * s, height: 190 * s,
    props: { cornerRadius: 34 * s, fills: [], strokes: [WHITE], strokeWeight: sw(20), strokeAlign: 'center' } });
  kids.push({ type: 'vector', name: 'Flap', x: 0, y: 0, path: `M ${P(140, 134)} L ${P(256, 216)} L ${P(372, 134)}`,
    props: { fills: [], strokes: [WHITE], strokeWeight: sw(20), strokeCap: 'round', strokeJoin: 'round' } });
  // Nest: solid bowl with woven twig lines
  kids.push({ type: 'vector', name: 'Nest bowl', x: 0, y: 0,
    path: `M ${P(86, 256)} Q ${P(256, 290)} ${P(426, 256)} C ${P(420, 372)} ${P(340, 414)} ${P(256, 414)} C ${P(172, 414)} ${P(92, 372)} ${P(86, 256)} Z`,
    props: { fills: [WHITE], strokes: [] } });
  const twig = (name, d) => kids.push({ type: 'vector', name, x: 0, y: 0, path: d,
    props: { fills: [], strokes: ['#a98bff'], strokeWeight: sw(11), strokeCap: 'round' } });
  twig('Weave 1', `M ${P(112, 306)} Q ${P(250, 342)} ${P(400, 300)}`);
  twig('Weave 2', `M ${P(136, 346)} Q ${P(262, 380)} ${P(378, 342)}`);
  twig('Weave 3', `M ${P(176, 382)} Q ${P(252, 404)} ${P(336, 376)}`);
  // Notification dot
  kids.push({ type: 'ellipse', name: 'Notification', x: ox + 366 * s, y: oy + 76 * s, width: 64 * s, height: 64 * s,
    props: { fills: ['#ffd166'], strokes: ['#8a5cff'], strokeWeight: sw(10), strokeAlign: 'outside' } });
  return kids;
}

const cmds = [
  { command: 'node.create', params: { type: 'frame', name: 'Logo Icon', x: 0, y: 0, width: 512, height: 512, props: { fills: [], clip: false }, children: icon(1, 0, 0) } },
  { command: 'node.create', params: { type: 'frame', name: 'Logo Horizontal', x: 640, y: 0, width: 1080, height: 360, props: { fills: [], clip: false },
    children: [
      ...icon(0.5625, 36, 36),
      { type: 'text', name: 'Wordmark', text: 'Mailnest', x: 370, y: 84, props: { fontFamily: 'Plus Jakarta Sans', fontWeight: 800, fontSize: 150, letterSpacing: '-3%', fills: [GRAD], textAutoResize: 'widthAndHeight' } },
    ] } },
];
writeFileSync(process.argv[2], JSON.stringify(cmds, null, 1));
