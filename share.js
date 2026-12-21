// Renders share images (1080x1350, the 4:5 size Instagram and iMessage show well) on a canvas,
// then shares them with the phone's share sheet, or downloads them on desktop.

const W = 1080, H = 1350;
const BG = '#f6f4ef', INK = '#1d1d1f', MUTED = '#6e6a63', ACCENT = '#e4572e', LINE = '#e6e1d8';
const FONT = '-apple-system, "SF Pro Display", "Segoe UI", system-ui, sans-serif';

function canvas() {
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'); g.fillStyle = BG; g.fillRect(0, 0, W, H);
  return [c, g];
}
function circle(g, x, y, r, color, letter, ring = false) {
  if (ring) { g.beginPath(); g.arc(x, y, r + 10, 0, Math.PI * 2); g.fillStyle = BG; g.fill(); }
  g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fillStyle = color; g.fill();
  g.fillStyle = '#fff'; g.font = `700 ${Math.round(r * 0.9)}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(letter, x, y + 4);
}
// Wraps text into at most maxLines lines, adding an ellipsis if cut.
function wrap(g, text, x, y, maxW, lineH, maxLines = 2) {
  const words = String(text).split(' '); let line = '', lines = [];
  for (const w of words) {
    const t = line ? `${line} ${w}` : w;
    if (g.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t;
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) { lines = lines.slice(0, maxLines); lines[maxLines - 1] = lines[maxLines - 1].replace(/\s*\S*$/, '…'); }
  lines.forEach((l, i) => g.fillText(l, x, y + i * lineH));
  return lines.length * lineH;
}
function footer(g, text = 'friends feed') {
  g.fillStyle = MUTED; g.font = `600 34px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  g.fillText(text, W / 2, H - 60);
}

export function matchImage(A, B, m) {
  const [c, g] = canvas();
  circle(g, W / 2 - 80, 230, 120, A.color, A.person.name[0]);
  circle(g, W / 2 + 80, 230, 120, B.color, B.person.name[0], true);
  circle(g, W / 2 + 80, 230, 120, B.color, B.person.name[0]);
  g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  g.fillStyle = INK; g.font = `700 56px ${FONT}`;
  wrap(g, `${A.person.name} & ${B.person.name}`, W / 2, 450, W - 140, 64, 2);
  g.fillStyle = ACCENT; g.font = `800 230px ${FONT}`; g.fillText(`${m.score}%`, W / 2, 740);
  g.fillStyle = MUTED; g.font = `500 40px ${FONT}`; g.fillText('match', W / 2, 800);
  g.textAlign = 'left'; let y = 900;
  for (const r of m.reasons.slice(0, 4)) {
    g.strokeStyle = LINE; g.lineWidth = 3; g.beginPath(); g.moveTo(90, y - 50); g.lineTo(W - 90, y - 50); g.stroke();
    g.fillStyle = INK; g.font = `500 42px ${FONT}`;
    y += wrap(g, `${r.emoji}  ${r.text}`, 100, y, W - 200, 52, 2) + 34;
    if (y > H - 160) break;
  }
  footer(g);
  return c;
}

export function recapImage(title, range, blocks, labelFor) {
  const [c, g] = canvas();
  g.textAlign = 'left'; g.textBaseline = 'alphabetic';
  g.fillStyle = INK; g.font = `800 88px ${FONT}`; g.fillText(title, 90, 170);
  g.fillStyle = MUTED; g.font = `500 40px ${FONT}`; g.fillText(range, 90, 230);
  let y = 330;
  for (const { p, ms } of blocks) {
    if (y > H - 220) break;
    circle(g, 125, y - 14, 36, p.color, p.person.name[0]);
    g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    g.fillStyle = INK; g.font = `700 46px ${FONT}`; g.fillText(p.person.name, 185, y);
    y += 64;
    g.font = `500 38px ${FONT}`;
    for (const m of ms.slice(0, 3)) {
      if (y > H - 180) break;
      g.fillStyle = INK; y += wrap(g, `${labelFor(m.interest)}  ${m.title}`, 110, y, W - 200, 48, 1) + 8;
    }
    if (ms.length > 3) { g.fillStyle = MUTED; g.font = `500 34px ${FONT}`; g.fillText(`+${ms.length - 3} more`, 110, y); y += 48; }
    y += 40;
  }
  footer(g);
  return c;
}

// Share sheet on phones (as an image file), download elsewhere.
export async function shareCanvas(c, filename, text) {
  const blob = await new Promise(r => c.toBlob(r, 'image/png'));
  const file = new File([blob], filename, { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], text }); return 'shared'; }
    catch (e) { if (e.name === 'AbortError') return 'cancelled'; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  return 'downloaded';
}
