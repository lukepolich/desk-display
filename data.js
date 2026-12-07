/* Everything the display needs, fetched straight from the phone: no server of our own.
   ESPN's scoreboard and Open-Meteo both allow direct browser requests.
   Settings live in this browser's localStorage. */
(() => {
  const S = window.Sports;
  const HOUR = 3600 * 1000;

  // ---------- settings ----------
  const KEY = 'desk-settings';
  const DEFAULTS = {
    theme: 'navy',                 // navy | hud | dark | light | oled
    accent: '#5fb3cf',
    clock24: false,
    night: { enabled: true, start: '22:00', end: '07:00', level: 0.35 },
    burnInShift: true,
    weather: { name: 'Chicago, IL', lat: 41.88, lon: -87.63, units: 'fahrenheit' },
    teams: [
      { league: 'nfl', id: '3', abbr: 'CHI', name: 'Bears', logo: 'https://a.espncdn.com/i/teamlogos/nfl/500/chi.png' },
      { league: 'nba', id: '4', abbr: 'CHI', name: 'Bulls', logo: 'https://a.espncdn.com/i/teamlogos/nba/500/chi.png' },
      { league: 'mlb', id: '16', abbr: 'CHC', name: 'Cubs', logo: 'https://a.espncdn.com/i/teamlogos/mlb/500/chc.png' },
    ],
    bigGames: { leagues: ['nfl', 'nba', 'ncaaf'], count: 4 },
    spotifyClientId: '',
  };

  // Fill gaps with defaults and drop anything malformed. Used for saved settings and for
  // settings arriving in a link from another device, so it trusts nothing.
  function normalize(input) {
    const saved = input && typeof input === 'object' ? input : {};
    const pick = (v, ok, dflt) => (ok(v) ? v : dflt);
    const isTime = v => typeof v === 'string' && /^\d\d:\d\d$/.test(v);
    const num = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
    const n = saved.night || {}, w = saved.weather || {}, b = saved.bigGames || {};
    const teams = Array.isArray(saved.teams) ? saved.teams : DEFAULTS.teams;
    return {
      theme: pick(saved.theme, v => ['navy', 'hud', 'dark', 'light', 'oled'].includes(v), DEFAULTS.theme),
      accent: pick(saved.accent, v => /^#[0-9a-f]{6}$/i.test(v || ''), DEFAULTS.accent),
      clock24: typeof saved.clock24 === 'boolean' ? saved.clock24 : DEFAULTS.clock24,
      burnInShift: typeof saved.burnInShift === 'boolean' ? saved.burnInShift : DEFAULTS.burnInShift,
      night: {
        enabled: typeof n.enabled === 'boolean' ? n.enabled : DEFAULTS.night.enabled,
        start: pick(n.start, isTime, DEFAULTS.night.start),
        end: pick(n.end, isTime, DEFAULTS.night.end),
        level: pick(n.level, v => num(v, 0.05, 1), DEFAULTS.night.level),
      },
      weather: num(w.lat, -90, 90) && num(w.lon, -180, 180) ? {
        name: String(w.name || '').slice(0, 80), lat: w.lat, lon: w.lon,
        units: w.units === 'celsius' ? 'celsius' : 'fahrenheit',
      } : { ...DEFAULTS.weather },
      teams: teams
        .filter(t => t && S.LEAGUES[t.league] && /^\d+$/.test(String(t.id)))
        .slice(0, 8)
        .map(t => ({
          league: t.league, id: String(t.id), abbr: String(t.abbr || '').slice(0, 6), name: String(t.name || '').slice(0, 40),
          logo: typeof t.logo === 'string' && t.logo.startsWith('https://a.espncdn.com/') ? t.logo.slice(0, 200) : null,
        })),
      bigGames: {
        leagues: (Array.isArray(b.leagues) ? b.leagues : DEFAULTS.bigGames.leagues).filter(l => S.LEAGUES[l]),
        count: Number.isInteger(b.count) && b.count >= 0 && b.count <= 8 ? b.count : DEFAULTS.bigGames.count,
      },
      spotifyClientId: typeof saved.spotifyClientId === 'string' && /^[0-9a-z]{0,64}$/i.test(saved.spotifyClientId.trim()) ? saved.spotifyClientId.trim() : '',
    };
  }
  function loadSettings() {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch {}
    return normalize(saved);
  }
  function saveSettings(s) {
    localStorage.setItem(KEY, JSON.stringify(s));
  }

  // ---------- moving settings to another device ----------
  // The settings ride in the part of the link after "#", which browsers never send to
  // any server: they go from this device to the other one and nowhere else.
  const LINK_KEY = 'settings=1.';
  function toB64url(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = ''; bytes.forEach(b => { bin += String.fromCharCode(b); });
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function fromB64url(s) {
    const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
    return new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0)));
  }
  function settingsLink(settings) {
    const base = location.origin + location.pathname.replace(/index\.html$/, '');
    return `${base}#${LINK_KEY}${toB64url(JSON.stringify(normalize(settings)))}`;
  }
  // Accepts a whole link, or just the part after "#". Returns settings, or null if it isn't one.
  function readSettingsLink(text) {
    const s = String(text || '').trim();
    const i = s.indexOf(LINK_KEY);
    if (i < 0) return null;
    try { return normalize(JSON.parse(fromB64url(s.slice(i + LINK_KEY.length).split(/[&\s]/)[0]))); }
    catch { return null; }
  }

  // ---------- fetch with a small cache (stale data beats a blank screen) ----------
  const cache = new Map();
  async function cachedJson(url, ttlMs) {
    const hit = cache.get(url);
    if (hit && Date.now() - hit.at < ttlMs) return hit.value;
    try {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 12000);
      const r = await fetch(url, { signal: ctl.signal, cache: 'no-store' }).finally(() => clearTimeout(timer));
      if (!r.ok) throw new Error(`${r.status} from ${new URL(url).host}`);
      const value = await r.json();
      cache.set(url, { at: Date.now(), value });
      return value;
    } catch (err) {
      if (hit) return hit.value;
      throw err;
    }
  }

  // ---------- weather ----------
  async function getWeather(settings) {
    const w = settings.weather;
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${w.lat}&longitude=${w.lon}`
      + `&current=temperature_2m,apparent_temperature,weather_code,is_day,wind_speed_10m,relative_humidity_2m`
      + `&hourly=temperature_2m,weather_code,precipitation_probability,is_day&forecast_hours=12`
      + `&daily=temperature_2m_max,temperature_2m_min,weather_code,precipitation_probability_max`
      + `&temperature_unit=${w.units === 'celsius' ? 'celsius' : 'fahrenheit'}&wind_speed_unit=mph&timezone=auto&forecast_days=5`;
    const d = await cachedJson(url, 10 * 60 * 1000);
    return {
      place: w.name,
      now: {
        temp: d.current.temperature_2m, feels: d.current.apparent_temperature,
        code: d.current.weather_code, day: !!d.current.is_day,
      },
      hourly: d.hourly.time.map((t, i) => ({
        time: t, temp: d.hourly.temperature_2m[i], code: d.hourly.weather_code[i],
        rain: d.hourly.precipitation_probability[i], day: !!d.hourly.is_day[i],
      })),
      daily: d.daily.time.map((t, i) => ({
        date: t, hi: d.daily.temperature_2m_max[i], lo: d.daily.temperature_2m_min[i],
        code: d.daily.weather_code[i], rain: d.daily.precipitation_probability_max[i],
      })),
    };
  }

  async function geocode(q) {
    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=6&language=en&format=json`;
    const d = await cachedJson(url, 24 * HOUR);
    return (d.results || []).map(r => ({
      name: [r.name, r.admin1, r.country_code === 'US' ? null : r.country].filter(Boolean).join(', '),
      lat: r.latitude, lon: r.longitude,
    }));
  }

  // ---------- sports ----------
  async function scoreboard(league) {
    const d = await cachedJson(`${S.espnBase(league)}/scoreboard`, 25 * 1000);
    return (d.events || []).map(e => S.normalizeEvent(e, league)).filter(Boolean);
  }
  // The team's schedule also carries its name, logos, color, record and standing.
  // (ESPN's separate team pages don't allow browser requests; the schedule does.)
  async function teamSchedule(league, teamId) {
    const d = await cachedJson(`${S.espnBase(league)}/teams/${teamId}/schedule`, 15 * 60 * 1000);
    const t = d.team || {};
    const listed = ((await teamDirectory().catch(() => ({})))[league] || []).find(x => x.id === String(teamId)) || {};
    const team = {
      id: String(t.id || teamId), abbr: t.abbreviation || listed.abbr, name: t.name || listed.name, full: t.displayName || listed.full,
      color: t.color ? '#' + t.color : listed.color || null, alt: listed.alt || null,
      logo: t.logo || listed.logo || null, logoDark: t.logoDark || t.logo || listed.logo || null,
      record: t.recordSummary || null, standing: t.standingSummary || null,
    };
    return { team, games: (d.events || []).map(e => S.normalizeEvent(e, league)).filter(Boolean) };
  }

  async function getSports(settings) {
    const now = Date.now();
    const mine = await Promise.all(settings.teams.map(async t => {
      const label = S.LEAGUES[t.league].label;
      try {
        const [sched, board] = await Promise.all([teamSchedule(t.league, t.id), scoreboard(t.league).catch(() => [])]);
        const current = board.find(g => S.involves(g, t.id) && S.isCurrent(g, now)) || null;
        const { last, next } = S.pickLastNext(sched.games, now);
        return { league: t.league, leagueLabel: label, team: sched.team, current, last: current && current.state === 'post' ? null : last, next };
      } catch (err) {
        return { league: t.league, leagueLabel: label, team: { id: t.id, abbr: t.abbr, name: t.name, logo: t.logo }, error: String(err.message || err) };
      }
    }));
    const boards = await Promise.all(settings.bigGames.leagues.map(l => scoreboard(l).catch(() => [])));
    const big = S.rankBigGames(boards.flat(), settings.teams.map(t => t.id), now, settings.bigGames.count);
    return { mine, big, at: now };
  }

  // Every team in every league, bundled with the app (see scripts/build-teams.js).
  let directory = null;
  function teamDirectory() {
    if (!directory) directory = fetch('teams.json').then(r => { if (!r.ok) throw new Error('teams.json ' + r.status); return r.json(); })
      .catch(e => { directory = null; throw e; });
    return directory;
  }
  async function teamList(league) {
    return (await teamDirectory())[league] || [];
  }

  const leagues = () => Object.entries(S.LEAGUES).map(([key, v]) => ({ key, label: v.label }));

  window.Data = { loadSettings, saveSettings, settingsLink, readSettingsLink, getWeather, geocode, getSports, teamList, leagues };
})();
