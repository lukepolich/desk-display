// Turns ESPN's public scoreboard / schedule JSON into the small shapes the display uses.
// Pure functions only: no network here, so this is what the tests cover.
// Loads in the browser (window.Sports) and in Node (module.exports) for the tests.
(function (root) {

const LEAGUES = {
  nfl:   { sport: 'football',   league: 'nfl',                       label: 'NFL' },
  ncaaf: { sport: 'football',   league: 'college-football',          label: 'College Football' },
  nba:   { sport: 'basketball', league: 'nba',                       label: 'NBA' },
  ncaam: { sport: 'basketball', league: 'mens-college-basketball',   label: "Men's College Basketball" },
  wnba:  { sport: 'basketball', league: 'wnba',                      label: 'WNBA' },
  mlb:   { sport: 'baseball',   league: 'mlb',                       label: 'MLB' },
  nhl:   { sport: 'hockey',     league: 'nhl',                       label: 'NHL' },
  mls:   { sport: 'soccer',     league: 'usa.1',                     label: 'MLS' },
  epl:   { sport: 'soccer',     league: 'eng.1',                     label: 'Premier League' },
};

const HOUR = 3600 * 1000;

function num(v) {
  if (v == null) return null;
  if (typeof v === 'object') v = v.displayValue ?? v.value;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function logoOf(team) {
  if (!team) return null;
  if (team.logo) return team.logo;
  const logos = team.logos || [];
  const dflt = logos.find(l => (l.rel || []).includes('default')) || logos[0];
  return dflt ? dflt.href : null;
}

function darkLogoOf(team) {
  if (!team) return null;
  if (team.logoDark) return team.logoDark;
  const l = (team.logos || []).find(x => (x.rel || []).includes('dark'));
  return l ? l.href : logoOf(team);
}

function recordOf(c) {
  if (c.records && c.records[0]) return c.records[0].summary || null;
  if (c.record && c.record[0]) return c.record[0].displayValue || null;
  return null;
}

function broadcastOf(comp) {
  const b = (comp.broadcasts || [])[0];
  if (!b) return null;
  if (b.names && b.names[0]) return { name: b.names[0], national: (b.market || '') === 'national' };
  if (b.media && b.media.shortName) {
    const market = b.market && (b.market.type || b.market);
    return { name: b.media.shortName, national: String(market).toLowerCase() === 'national' };
  }
  return null;
}

function side(c) {
  const t = c.team || {};
  const rank = c.curatedRank && c.curatedRank.current;
  return {
    id: String(t.id ?? c.id ?? ''),
    abbr: t.abbreviation || '',
    name: t.shortDisplayName || t.name || t.displayName || '',
    logo: logoOf(t),
    logoDark: darkLogoOf(t),
    color: t.color ? '#' + t.color : null,
    score: num(c.score),
    record: recordOf(c),
    rank: rank && rank <= 25 ? rank : null,
    winner: c.winner === true,
  };
}

function normalizeEvent(ev, leagueKey) {
  const comp = (ev.competitions || [])[0] || {};
  const status = comp.status || ev.status || {};
  const type = status.type || {};
  const cs = comp.competitors || [];
  const home = cs.find(c => c.homeAway === 'home') || cs[0];
  const away = cs.find(c => c.homeAway === 'away') || cs[1];
  if (!home || !away) return null;
  return {
    id: String(ev.id),
    league: leagueKey,
    leagueLabel: (LEAGUES[leagueKey] || {}).label || leagueKey,
    start: ev.date || comp.date,
    state: type.state || 'pre',          // pre | in | post
    completed: !!type.completed,
    detail: type.shortDetail || type.detail || '',
    period: status.period || 0,
    broadcast: broadcastOf(comp),
    home: side(home),
    away: side(away),
  };
}

function involves(game, teamId) {
  return game.home.id === String(teamId) || game.away.id === String(teamId);
}

// Is a scoreboard game "today's game" for a team, worth showing in place of last/next?
function isCurrent(game, now) {
  const start = Date.parse(game.start);
  if (game.state === 'in') return true;
  if (game.state === 'pre') return start - now < 24 * HOUR;
  return now - start < 18 * HOUR;          // finished: keep it up for the rest of the day
}

function pickLastNext(games, now) {
  let last = null, next = null;
  for (const g of games) {
    const t = Date.parse(g.start);
    if (g.state === 'post' || g.completed) {
      if (!last || t > Date.parse(last.start)) last = g;
    } else if (g.state === 'pre' && t > now - 4 * HOUR) {
      if (!next || t < Date.parse(next.start)) next = g;
    } else if (g.state === 'in') {
      next = g;
    }
  }
  return { last, next };
}

function margin(g) {
  if (g.home.score == null || g.away.score == null) return 99;
  return Math.abs(g.home.score - g.away.score);
}

// "Late" = final period or later for the sport.
function isLate(g) {
  const sport = (LEAGUES[g.league] || {}).sport;
  const finalPeriod = { football: 4, basketball: g.league === 'ncaam' ? 2 : 4, hockey: 3, baseball: 7, soccer: 2 }[sport] || 4;
  return g.period >= finalPeriod;
}

function closeThreshold(g) {
  const sport = (LEAGUES[g.league] || {}).sport;
  return { football: 8, basketball: 6, hockey: 1, baseball: 2, soccer: 1 }[sport] ?? 5;
}

function bigGameScore(g, now) {
  const start = Date.parse(g.start);
  let s = 0;
  if (g.state === 'in') {
    s = 100;
    if (margin(g) <= closeThreshold(g)) s += isLate(g) ? 60 : 25;
  } else if (g.state === 'pre') {
    if (start - now > 4 * HOUR) return -1;
    s = 20;
  } else {
    if (now - start > 8 * HOUR) return -1;
    s = 5;
  }
  if (g.broadcast && g.broadcast.national) s += 20;
  if (g.home.rank && g.away.rank) s += 30;
  else if (g.home.rank || g.away.rank) s += 10;
  return s;
}

function rankBigGames(games, myTeamIds, now, count) {
  const mine = new Set(myTeamIds.map(String));
  return games
    .filter(g => !mine.has(g.home.id) && !mine.has(g.away.id))
    .map(g => ({ g, s: bigGameScore(g, now) }))
    .filter(x => x.s >= 0)
    .sort((a, b) => b.s - a.s || Date.parse(a.g.start) - Date.parse(b.g.start))
    .slice(0, count)
    .map(x => x.g);
}

function espnBase(leagueKey) {
  const L = LEAGUES[leagueKey];
  if (!L) throw new Error('unknown league ' + leagueKey);
  return `https://site.api.espn.com/apis/site/v2/sports/${L.sport}/${L.league}`;
}

const api = { LEAGUES, normalizeEvent, involves, isCurrent, pickLastNext, rankBigGames, bigGameScore, espnBase, logoOf, darkLogoOf };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
else root.Sports = api;
})(this);
