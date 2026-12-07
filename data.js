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

  function loadSettings() {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch {}
    const s = {
      ...DEFAULTS, ...saved,
      night: { ...DEFAULTS.night, ...(saved.night || {}) },
      weather: { ...DEFAULTS.weather, ...(saved.weather || {}) },
      bigGames: { ...DEFAULTS.bigGames, ...(saved.bigGames || {}) },
    };
    if (!['navy', 'hud', 'dark', 'light', 'oled'].includes(s.theme)) s.theme = DEFAULTS.theme;
    if (!/^#[0-9a-f]{6}$/i.test(s.accent)) s.accent = DEFAULTS.accent;
    if (!Array.isArray(s.teams)) s.teams = DEFAULTS.teams;
    s.teams = s.teams.filter(t => t && S.LEAGUES[t.league] && /^\d+$/.test(String(t.id))).slice(0, 8);
    s.bigGames.leagues = (s.bigGames.leagues || []).filter(l => S.LEAGUES[l]);
    return s;
  }
  function saveSettings(s) {
    localStorage.setItem(KEY, JSON.stringify(s));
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

  window.Data = { loadSettings, saveSettings, getWeather, geocode, getSports, teamList, leagues };
})();
