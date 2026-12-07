// Weather icons (inline SVG, 64x64 viewBox) and small UI glyphs.
// Each icon gets a unique gradient id suffix so several can share a page.
let uid = 0;

const WMO = {
  0: 'Clear', 1: 'Mostly clear', 2: 'Partly cloudy', 3: 'Cloudy',
  45: 'Fog', 48: 'Freezing fog',
  51: 'Light drizzle', 53: 'Drizzle', 55: 'Heavy drizzle', 56: 'Freezing drizzle', 57: 'Freezing drizzle',
  61: 'Light rain', 63: 'Rain', 65: 'Heavy rain', 66: 'Freezing rain', 67: 'Freezing rain',
  71: 'Light snow', 73: 'Snow', 75: 'Heavy snow', 77: 'Snow grains',
  80: 'Showers', 81: 'Showers', 82: 'Heavy showers', 85: 'Snow showers', 86: 'Snow showers',
  95: 'Thunderstorms', 96: 'Thunder & hail', 99: 'Thunder & hail',
};

function kind(code) {
  if (code === 0) return 'clear';
  if (code === 1) return 'mostly';
  if (code === 2) return 'partly';
  if (code === 3) return 'cloudy';
  if (code === 45 || code === 48) return 'fog';
  if ((code >= 51 && code <= 57)) return 'drizzle';
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return 'rain';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
  if (code >= 95) return 'storm';
  return 'cloudy';
}

function defs(id) {
  return `<defs>
    <radialGradient id="sun${id}" cx="40%" cy="38%" r="70%"><stop offset="0" stop-color="#ffe680"/><stop offset=".6" stop-color="#ffc23d"/><stop offset="1" stop-color="#ff9a1f"/></radialGradient>
    <radialGradient id="moon${id}" cx="40%" cy="35%" r="75%"><stop offset="0" stop-color="#fdfbf0"/><stop offset="1" stop-color="#c9cfe0"/></radialGradient>
    <linearGradient id="cl${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#c8d3df"/></linearGradient>
    <linearGradient id="dk${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b9c4d0"/><stop offset="1" stop-color="#7e8b99"/></linearGradient>
    <linearGradient id="bolt${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff07a"/><stop offset="1" stop-color="#ffb000"/></linearGradient>
  </defs>`;
}

const sun = (id, cx = 32, cy = 32, r = 12) => {
  let rays = '';
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4, r1 = r + 5, r2 = r + 10;
    rays += `<line x1="${cx + r1 * Math.cos(a)}" y1="${cy + r1 * Math.sin(a)}" x2="${cx + r2 * Math.cos(a)}" y2="${cy + r2 * Math.sin(a)}"/>`;
  }
  return `<g class="wx-sun"><g stroke="#ffb627" stroke-width="3.2" stroke-linecap="round">${rays}</g><circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#sun${id})"/></g>`;
};
// Crescent: a full disc with a second, offset disc masked out of it.
const moon = (id, cx = 32, cy = 30, r = 13) =>
  `<mask id="mm${id}"><rect width="64" height="64" fill="#fff"/><circle cx="${cx + r * .55}" cy="${cy - r * .45}" r="${r * .85}" fill="#000"/></mask>`
  + `<circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#moon${id})" stroke="rgba(60,70,90,.35)" stroke-width="1" mask="url(#mm${id})"/>`;
const cloud = (id, dx = 0, dy = 0, fill = 'cl') =>
  `<path transform="translate(${dx} ${dy})" d="M18 50h28a10 10 0 0 0 1.6-19.9A14 14 0 0 0 20.5 27 11.5 11.5 0 0 0 18 50z" fill="url(#${fill}${id})" stroke="rgba(0,0,0,.08)" stroke-width="1"/>`;
const drops = (n, color = '#4fb3ff', dash = false) => {
  let s = '';
  for (let i = 0; i < n; i++) {
    const x = 22 + i * 9;
    s += dash
      ? `<line x1="${x}" y1="54" x2="${x - 2}" y2="59" stroke="${color}" stroke-width="2.6" stroke-linecap="round"/>`
      : `<path d="M${x} 53 q-3 5 0 7 q3 -2 0 -7z" fill="${color}"/>`;
  }
  return `<g class="wx-rain">${s}</g>`;
};
const flakes = () => {
  let s = '';
  [22, 32, 42].forEach((x, i) => {
    const y = 56 + (i % 2) * 2;
    s += `<g stroke="#e8f4ff" stroke-width="2" stroke-linecap="round"><line x1="${x - 3}" y1="${y}" x2="${x + 3}" y2="${y}"/><line x1="${x}" y1="${y - 3}" x2="${x}" y2="${y + 3}"/><line x1="${x - 2}" y1="${y - 2}" x2="${x + 2}" y2="${y + 2}"/><line x1="${x + 2}" y1="${y - 2}" x2="${x - 2}" y2="${y + 2}"/></g>`;
  });
  return `<g class="wx-snow">${s}</g>`;
};

function weatherIcon(code, day = true) {
  const id = ++uid;
  const k = kind(code);
  const celestial = (x, y, r) => (day ? sun(id, x, y, r) : moon(id, x, y, r + 1));
  let body;
  switch (k) {
    case 'clear': body = day ? sun(id) : moon(id, 30, 30, 15); break;
    case 'mostly': body = celestial(26, 24, 11) + `<g transform="translate(10 12) scale(.75)">${cloud(id)}</g>`; break;
    case 'partly': body = celestial(24, 22, 10) + cloud(id, 2, 2); break;
    case 'cloudy': body = cloud(id, -6, -6, 'dk') + cloud(id, 2, 2); break;
    case 'fog': body = cloud(id, 0, -6) + `<g stroke="#b6c2cf" stroke-width="3" stroke-linecap="round"><line x1="14" y1="52" x2="50" y2="52"/><line x1="20" y1="58" x2="44" y2="58"/></g>`; break;
    case 'drizzle': body = cloud(id, 0, -6) + drops(3, '#7cc6ff', true); break;
    case 'rain': body = cloud(id, 0, -6, 'dk') + drops(3); break;
    case 'snow': body = cloud(id, 0, -6) + flakes(); break;
    case 'storm': body = cloud(id, 0, -8, 'dk') + `<path d="M34 42 l-8 11 h6 l-3 9 l10 -13 h-6 l3 -7z" fill="url(#bolt${id})"/>`; break;
  }
  return `<svg class="wx wx-${k}" viewBox="0 0 64 64" aria-hidden="true">${defs(id)}${body}</svg>`;
}

const GLYPHS = {
  prev: '<svg viewBox="0 0 24 24"><path d="M6 5h2v14H6zM20 5v14L9 12z" fill="currentColor"/></svg>',
  next: '<svg viewBox="0 0 24 24"><path d="M16 5h2v14h-2zM4 5v14l11-7z" fill="currentColor"/></svg>',
  play: '<svg viewBox="0 0 24 24"><path d="M7 4.5v15l13-7.5z" fill="currentColor"/></svg>',
  pause: '<svg viewBox="0 0 24 24"><path d="M6 4h4.5v16H6zM13.5 4H18v16h-4.5z" fill="currentColor"/></svg>',
  gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  spotify: '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm4.6 14.4a.6.6 0 0 1-.9.2c-2.4-1.5-5.4-1.8-9-1a.6.6 0 1 1-.3-1.2c3.9-.9 7.2-.5 9.9 1.1.3.2.4.6.3.9zm1.2-2.7a.8.8 0 0 1-1 .3c-2.7-1.7-6.9-2.2-10.2-1.2a.8.8 0 1 1-.4-1.5c3.7-1.1 8.4-.6 11.5 1.4.3.2.4.7.1 1zm.1-2.8C14.6 9 9.4 8.8 6.3 9.7a.9.9 0 1 1-.5-1.8c3.5-1.1 9.3-.9 13 1.3a.9.9 0 0 1-.9 1.7z"/></svg>',
  close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
};

window.Icons = { weatherIcon, GLYPHS, WMO };
