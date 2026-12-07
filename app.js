/* Desk Display. Runs entirely on the phone: data.js fetches scores and weather,
   spotify.js talks to Spotify, and settings are saved in this browser. */
(() => {
  const { weatherIcon, GLYPHS, WMO } = window.Icons;
  const { Data, Spotify } = window;
  const $ = id => document.getElementById(id);
  const html = document.documentElement;

  const THEMES = [
    { key: 'navy',  name: 'Navy',  bg: '#0b1320', card: '#16233a' },
    { key: 'hud',   name: 'HUD',   bg: '#05090d', card: '#0a1d26' },
    { key: 'dark',  name: 'Dark',  bg: '#0f0f10', card: '#242427' },
    { key: 'light', name: 'Light', bg: '#edf1f5', card: '#ffffff' },
    { key: 'oled',  name: 'OLED',  bg: '#000000', card: '#111111' },
  ];
  const ACCENTS = ['#5fb3cf', '#19d3f0', '#2ec4b6', '#4cc38a', '#f0b429', '#ff7a59', '#f25f8c', '#9b8cff', '#4f8cff'];

  let settings = null;
  let leagues = [];

  // ---------- helpers ----------
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function toast(msg, ms = 2600) {
    const t = $('toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), ms);
  }
  function readableInk(hex) {
    const n = parseInt(hex.slice(1), 16), rgb = [n >> 16, (n >> 8) & 255, n & 255].map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; });
    const L = .2126 * rgb[0] + .7152 * rgb[1] + .0722 * rgb[2];
    return L > .36 ? '#06121a' : '#ffffff';
  }
  const isDarkTheme = () => settings && settings.theme !== 'light';
  function lum(hex) {
    const n = parseInt(String(hex).slice(1), 16);
    return Number.isFinite(n) ? (.2126 * (n >> 16) + .7152 * ((n >> 8) & 255) + .0722 * (n & 255)) / 255 : .5;
  }
  // Team stripe color that stays visible on the current theme.
  function teamColor(t) {
    if (!t || !t.color) return null;
    const bad = c => (isDarkTheme() ? lum(c) < .22 : lum(c) > .85);
    if (!bad(t.color)) return t.color;
    return t.alt && !bad(t.alt) ? t.alt : null;
  }
  const logoFor = t => (isDarkTheme() ? t.logoDark || t.logo : t.logo || t.logoDark);
  const fmtTime = (d, opts = {}) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: !settings?.clock24, ...opts });
  function fmtWhen(iso) {
    const d = new Date(iso), now = new Date();
    const day0 = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const days = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - day0) / 864e5);
    const t = fmtTime(d).replace(':00', '');
    if (days === 0) return `Today ${t}`;
    if (days === 1) return `Tomorrow ${t}`;
    if (days > 1 && days < 7) return `${d.toLocaleDateString([], { weekday: 'short' })} ${t}`;
    return d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
  }
  const mmss = ms => { if (!ms && ms !== 0) return ''; const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

  // ---------- look ----------
  function applyLook() {
    html.dataset.theme = settings.theme;
    html.style.setProperty('--accent', settings.accent);
    html.style.setProperty('--accent-ink', readableInk(settings.accent));
    const th = THEMES.find(t => t.key === settings.theme);
    document.querySelector('meta[name="theme-color"]').content = th ? th.bg : '#0b1320';
    localStorage.setItem('desk-look', JSON.stringify({ theme: settings.theme, accent: settings.accent }));
    tickClock(true);
    checkNight();
  }

  // ---------- clock ----------
  let lastMinute = -1;
  function tickClock(force) {
    const d = new Date();
    if (!force && d.getMinutes() === lastMinute) return;
    lastMinute = d.getMinutes();
    const parts = new Intl.DateTimeFormat([], { hour: 'numeric', minute: '2-digit', hour12: !settings?.clock24 }).formatToParts(d);
    const get = k => (parts.find(p => p.type === k) || {}).value || '';
    $('clock').textContent = `${get('hour')}:${get('minute')}`;
    $('ampm').textContent = settings?.clock24 ? '' : get('dayPeriod');
    $('date').textContent = d.toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' });
    checkNight();
  }

  // ---------- night + screen care ----------
  function inNight() {
    const n = settings?.night;
    if (!n || !n.enabled) return false;
    const d = new Date(), mins = d.getHours() * 60 + d.getMinutes();
    const toM = s => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
    const a = toM(n.start), b = toM(n.end);
    return a <= b ? mins >= a && mins < b : mins >= a || mins < b;
  }
  function checkNight() {
    if (!settings) return;
    const night = inNight();
    $('veil').style.opacity = night ? String(1 - settings.night.level) : '0';
    html.classList.toggle('is-night', night);
  }
  function shiftStage() {
    const s = $('stage');
    if (!settings?.burnInShift) { s.style.transform = ''; return; }
    const r = () => Math.round((Math.random() * 2 - 1) * 4);
    s.style.transform = `translate(${r()}px, ${r()}px)`;
  }
  let wakeLock = null;
  async function keepAwake() {
    try { if ('wakeLock' in navigator && document.visibilityState === 'visible') wakeLock = await navigator.wakeLock.request('screen'); } catch {}
  }

  // ---------- weather ----------
  async function loadWeather() {
    try {
      const w = await Data.getWeather(settings);
      $('wxIcon').innerHTML = weatherIcon(w.now.code, w.now.day);
      $('wxTemp').textContent = Math.round(w.now.temp);
      const today = w.daily[0];
      $('wxMeta').innerHTML = `<b>${esc(WMO[w.now.code] || '')}</b> · H ${Math.round(today.hi)}° L ${Math.round(today.lo)}° · Feels ${Math.round(w.now.feels)}°`;
      // next hours, then the coming days
      const hours = w.hourly.filter((h, i) => i > 0 && i % 3 === 0).slice(0, 2).map(h => ({
        label: new Date(h.time).toLocaleTimeString([], { hour: 'numeric', hour12: !settings.clock24 }).replace(' ', ''),
        code: h.code, day: h.day, t: `${Math.round(h.temp)}°`, rain: h.rain,
      }));
      const days = w.daily.slice(1, 4).map(d => ({
        label: new Date(d.date + 'T12:00').toLocaleDateString([], { weekday: 'short' }),
        code: d.code, day: true, t: `${Math.round(d.hi)}° <span class="lo">${Math.round(d.lo)}°</span>`, rain: d.rain,
      }));
      $('forecast').innerHTML = [...hours, ...days].map(f => `
        <div class="fc"><span class="label">${esc(f.label)}</span>${weatherIcon(f.code, f.day)}<span class="t">${f.t}</span>
        <span class="rain">${f.rain >= 30 ? f.rain + '%' : ''}</span></div>`).join('');
    } catch (e) {
      $('wxMeta').textContent = 'Weather unavailable';
    }
  }

  // ---------- sports ----------
  const prevScores = new Map();
  function teamRow(side, game, opts = {}) {
    const logo = logoFor(side);
    const lost = game.state === 'post' && (side.winner === false) && (game.home.winner || game.away.winner);
    const key = `${game.id}:${side.id}`;
    const before = prevScores.get(key);
    const flash = before != null && side.score != null && before !== side.score;
    if (side.score != null) prevScores.set(key, side.score);
    const showScore = game.state !== 'pre' && side.score != null;
    return `<div class="team-row${lost ? ' lost' : ''}">
      ${logo ? `<img class="logo" src="${esc(logo)}" alt="" loading="lazy">` : '<span class="logo ph"></span>'}
      <div class="tname"><b>${side.rank ? `<span class="rk">${side.rank}</span>` : ''}${esc(side.abbr)}</b><small>${esc(opts.sub ?? side.record ?? '')}</small></div>
      <div class="score${flash ? ' flash' : ''}">${showScore ? side.score : ''}</div>
    </div>`;
  }
  function statusOf(g) {
    if (g.state === 'in') return `<span class="status live">${esc(g.detail)}</span>`;
    if (g.state === 'post') return `<span class="status">${esc(g.detail || 'Final')}</span>`;
    return `<span class="status">${esc(fmtWhen(g.start))}</span>`;
  }
  function resultLine(game, teamId) {
    if (!game) return '';
    const me = game.home.id === teamId ? game.home : game.away;
    const op = me === game.home ? game.away : game.home;
    if (me.score == null || op.score == null) return '';
    const r = me.score > op.score ? 'W' : me.score < op.score ? 'L' : 'T';
    return `<span>Last <b class="res-${r}">${r}</b> ${me.score}–${op.score} ${me === game.home ? 'vs' : '@'} ${esc(op.abbr)}</span>`;
  }
  function gameTile(g, { mine, team, last } = {}) {
    const tc = mine && teamColor(team);
    const style = tc ? ` style="--team:${esc(tc)}"` : '';
    const head = mine ? `${esc(g.leagueLabel)} · ${esc(team.name || '')}` : esc(g.leagueLabel);
    const foot = [g.broadcast ? `<span>${esc(g.broadcast.name)}</span>` : '<span></span>', mine ? resultLine(last, team.id) : ''].join('');
    return `<article class="card tile${mine ? ' mine' : ''}"${style}>
      <div class="tile-head"><span class="label">${head}</span>${statusOf(g)}</div>
      ${teamRow(g.away, g)}${teamRow(g.home, g)}
      <div class="tile-foot">${foot}</div>
    </article>`;
  }
  function idleTeamTile(m) {
    const t = m.team, logo = logoFor(t);
    const tc = teamColor(t);
    const style = tc ? ` style="--team:${esc(tc)}"` : '';
    return `<article class="card tile mine"${style}>
      <div class="tile-head"><span class="label">${esc(m.leagueLabel)} · ${esc(t.name || t.abbr)}</span><span class="status">${m.error ? 'Offline' : 'No game scheduled'}</span></div>
      <div class="team-row">${logo ? `<img class="logo" src="${esc(logo)}" alt="">` : '<span class="logo ph"></span>'}
        <div class="tname"><b>${esc(t.abbr)}</b><small>${esc([t.record, t.standing].filter(Boolean).join(' · '))}</small></div><div></div></div>
      <div class="tile-foot">${resultLine(m.last, t.id)}</div>
    </article>`;
  }
  async function loadSports() {
    let data;
    try { data = await Data.getSports(settings); } catch { return scheduleSports(60); }
    const tiles = [];
    for (const m of data.mine) {
      if (m.current) tiles.push(gameTile(m.current, { mine: true, team: m.team, last: m.current.state === 'post' ? null : m.last }));
      else if (m.next) tiles.push(gameTile(m.next, { mine: true, team: m.team, last: m.last }));
      else tiles.push(idleTeamTile(m));
    }
    for (const g of data.big) tiles.push(gameTile(g));
    const track = $('scoreTrack');
    const keep = track.scrollLeft;
    track.innerHTML = tiles.join('') || '<div class="card tile empty">Add your teams in settings</div>';
    track.scrollLeft = keep;
    renderDots();
    const anyLive = [...data.mine.map(m => m.current), ...data.big].some(g => g && g.state === 'in');
    scheduleSports(anyLive ? 20 : 60);
  }
  function scheduleSports(sec) { clearTimeout(loadSports.t); loadSports.t = setTimeout(loadSports, sec * 1000); }

  // page through tiles if they don't all fit
  let userTouchedAt = 0;
  function pages() { const t = $('scoreTrack'); return Math.max(1, Math.ceil((t.scrollWidth - 4) / t.clientWidth)); }
  function renderDots() {
    let dots = document.querySelector('.scores .dots');
    const n = pages();
    if (n <= 1) { if (dots) dots.remove(); return; }
    if (!dots) { dots = document.createElement('div'); dots.className = 'dots'; $('scores').appendChild(dots); }
    const t = $('scoreTrack'), cur = Math.round(t.scrollLeft / t.clientWidth);
    dots.innerHTML = Array.from({ length: n }, (_, i) => `<i class="${i === cur ? 'on' : ''}"></i>`).join('');
  }
  function autoPage() {
    const t = $('scoreTrack');
    if (Date.now() - userTouchedAt < 20000 || pages() <= 1) return;
    const atEnd = t.scrollLeft + t.clientWidth >= t.scrollWidth - 8;
    t.scrollTo({ left: atEnd ? 0 : t.scrollLeft + t.clientWidth + 1, behavior: 'smooth' });
  }

  // ---------- spotify ----------
  let np = null;     // last now-playing payload
  async function loadSpotify() {
    let d;
    try { d = await Spotify.nowPlaying(); }
    catch (e) {
      if (e.code === 'slow_down') return;          // rate limited: keep showing what we have
      d = { error: e.code === 'not_connected' ? 'not_connected' : 'error' };
    }
    np = d;
    renderMusic();
  }
  function renderMusic() {
    const m = $('music'), d = np || { error: 'not_connected' };
    const set = (id, v) => { if ($(id).textContent !== v) $(id).textContent = v; };
    $('musicSrc').innerHTML = `<span class="eq"><i></i><i></i><i></i></span>${esc(d.device ? 'Spotify · ' + d.device : 'Spotify')}`;
    if (d.error) {
      m.dataset.state = 'off'; m.classList.remove('has-art'); setArt(null);
      set('trackTitle', d.error === 'not_connected' ? 'Spotify' : 'Spotify unavailable');
      set('trackArtist', d.error === 'not_connected' ? 'Connect it in settings' : 'Trying again…');
      return;
    }
    if (!d.title) {
      m.dataset.state = 'idle'; setArt(null); m.classList.remove('has-art');
      set('trackTitle', 'Nothing playing'); set('trackArtist', 'Play something on any device');
      $('bar').style.width = '0';
      $('btnPlay').innerHTML = GLYPHS.play;
      return;
    }
    m.dataset.state = d.playing ? 'playing' : 'paused';
    set('trackTitle', d.title); set('trackArtist', d.artist);
    setArt(d.art);
    $('btnPlay').innerHTML = d.playing ? GLYPHS.pause : GLYPHS.play;
    tickProgress();
  }
  let artUrl;
  function setArt(url) {
    if (url === artUrl) return;
    artUrl = url;
    const m = $('music');
    if (!url) { $('art').innerHTML = `<div class="art-empty">${GLYPHS.spotify}</div>`; $('musicBg').style.backgroundImage = ''; return; }
    const img = new Image();
    img.onload = () => {
      if (artUrl !== url) return;
      $('art').innerHTML = ''; $('art').appendChild(img);
      $('musicBg').style.backgroundImage = `url("${url}")`; m.classList.add('has-art');
    };
    img.alt = ''; img.src = url;
  }
  function tickProgress() {
    if (!np || !np.title || !np.duration) return;
    const pos = Math.min(np.duration, np.progress + (np.playing ? Date.now() - np.at : 0));
    $('bar').style.width = (pos / np.duration * 100).toFixed(2) + '%';
    $('tPos').textContent = mmss(pos); $('tDur').textContent = mmss(np.duration);
  }
  async function control(action) {
    if (!np || np.error) { openSettings(); return; }
    if (action === 'toggle') action = np.playing ? 'pause' : 'play';
    if (action === 'play' || action === 'pause') {   // feel instant
      np.progress = np.progress + (np.playing ? Date.now() - np.at : 0); np.at = Date.now();
      np.playing = action === 'play'; renderMusic();
    }
    const r = await Spotify.control(action).then(() => ({}), e => ({ error: e.code || 'error' }));
    if (r.error === 'premium') toast('Controls need Spotify Premium');
    else if (r.error === 'no_device') toast('Open Spotify on a device first');
    else if (r.error) toast("Couldn't reach Spotify");
    setTimeout(loadSpotify, 400);
  }

  // ---------- settings sheet ----------
  function save(patch, after) {
    Object.assign(settings, patch);
    try { Data.saveSettings(settings); } catch { toast("Couldn't save settings"); }
    Spotify.setClientId(settings.spotifyClientId);
    applyLook(); renderSettings();
    if (after) after();
  }
  function openSettings() { renderSettings(); $('settings').hidden = false; }
  function closeSettings() { $('settings').hidden = true; }

  function renderSettings() {
    if (!settings) return;
    $('themePick').innerHTML = THEMES.map(t => `<button class="theme-opt" data-theme-key="${t.key}" aria-pressed="${settings.theme === t.key}">
      <span class="mini" style="background:${t.bg}"><i style="background:${t.card}"></i><i style="background:${settings.accent}"></i><i style="background:${t.card}"></i></span>${t.name}</button>`).join('');
    const custom = !ACCENTS.includes(settings.accent);
    $('accentPick').innerHTML = ACCENTS.map(c => `<button class="sw" style="background:${c}" data-accent="${c}" aria-label="${c}" aria-pressed="${settings.accent === c}"></button>`).join('')
      + `<label class="sw sw-custom" aria-pressed="${custom}" title="Custom color"${custom ? ` style="background:${settings.accent}"` : ''}><input type="color" id="accentCustom" value="${settings.accent}"></label>`;
    $('clock24').checked = settings.clock24;
    $('burnIn').checked = settings.burnInShift;
    $('nightOn').checked = settings.night.enabled;
    $('nightStart').value = settings.night.start;
    $('nightEnd').value = settings.night.end;
    $('nightLevel').value = Math.round(settings.night.level * 100);
    $('placeName').textContent = settings.weather.name;
    $('unitsPick').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === settings.weather.units));
    $('teamList').innerHTML = settings.teams.map((t, i) => `<div class="team-item">${t.logo ? `<img src="${esc(t.logo)}" alt="">` : '<img alt="" style="visibility:hidden">'}
      <span>${esc(t.name)}<small>${esc((leagues.find(l => l.key === t.league) || {}).label || t.league)}</small></span>
      <button data-remove="${i}" aria-label="Remove ${esc(t.name)}">${GLYPHS.close}</button></div>`).join('') || '<p class="hint">No teams yet.</p>';
    $('bigLeagues').innerHTML = leagues.map(l => `<button class="chip" data-big="${l.key}" aria-pressed="${settings.bigGames.leagues.includes(l.key)}">${esc(l.label)}</button>`).join('');
    $('bigCount').value = settings.bigGames.count; $('bigCountVal').textContent = settings.bigGames.count;
    if (document.activeElement !== $('spClientId')) $('spClientId').value = settings.spotifyClientId;
    const on = Spotify.connected();
    $('spStatus').textContent = on ? 'Connected ✓' : settings.spotifyClientId ? 'Not signed in yet' : 'Not set up';
    $('spConnect').textContent = on ? 'Disconnect' : 'Connect Spotify';
    $('spConnect').classList.toggle('ghost', on);
    $('spConnect').disabled = !on && !settings.spotifyClientId;
    $('spSteps').innerHTML = `
      <li>Go to <a href="https://developer.spotify.com/dashboard" target="_blank" rel="noopener">developer.spotify.com/dashboard</a> (easiest on a computer), sign in, and choose <b>Create app</b>. Any name works.</li>
      <li>For <b>Redirect URI</b> enter <code>${esc(Spotify.redirectUri())}</code>, tick <b>Web API</b>, and save.</li>
      <li>Copy the app's <b>Client ID</b> into the box above.</li>
      <li>Tap <b>Connect Spotify</b> on this screen and approve. Skip and pause need Spotify Premium.</li>`;
  }

  // Show what a settings link holds and let the person choose before anything changes.
  function offerImport(incoming) {
    const label = k => (leagues.find(l => l.key === k) || {}).label || k;
    const theme = (THEMES.find(t => t.key === incoming.theme) || {}).name || incoming.theme;
    const rows = [
      ['Teams', incoming.teams.map(t => t.name).join(', ') || 'None'],
      ['Weather', `${incoming.weather.name} · °${incoming.weather.units === 'celsius' ? 'C' : 'F'}`],
      ['Big games', incoming.bigGames.count ? incoming.bigGames.leagues.map(label).join(', ') || 'None' : 'Off'],
      ['Look', `${theme} <i style="display:inline-block;width:12px;height:12px;border-radius:50%;vertical-align:-1px;background:${incoming.accent}"></i>`],
      ['Spotify', incoming.spotifyClientId ? 'App ID included (sign in here once)' : 'Not set up'],
    ];
    $('importSummary').innerHTML = rows.map(([k, v]) => `<div><span>${k}</span><b>${k === 'Look' ? v : esc(v)}</b></div>`).join('');
    $('importDlg').incoming = incoming;
    $('importDlg').showModal();
  }

  async function loadTeamsFor(league) {
    const sel = $('teamSel');
    sel.innerHTML = '<option value="">Loading…</option>';
    try {
      const list = await Data.teamList(league);
      sel.innerHTML = '<option value="">Pick a team…</option>' + list.map(t => `<option value="${esc(t.id)}" data-abbr="${esc(t.abbr)}" data-name="${esc(t.name)}" data-logo="${esc(t.logo || '')}">${esc(t.full)}</option>`).join('');
    } catch { sel.innerHTML = '<option value="">Couldn\'t load teams</option>'; }
  }

  function wireSettings() {
    $('openSettings').innerHTML = GLYPHS.gear;
    $('closeSettings').innerHTML = GLYPHS.close;
    $('openSettings').onclick = openSettings;
    $('closeSettings').onclick = closeSettings;
    $('fullscreenBtn').onclick = () => {
      if (document.fullscreenElement) document.exitFullscreen();
      else document.documentElement.requestFullscreen({ navigationUI: 'hide' }).then(() => screen.orientation?.lock?.('landscape').catch(() => {})).catch(() => toast('Full screen not available here'));
      closeSettings();
    };
    $('settings').addEventListener('click', e => {
      const th = e.target.closest('[data-theme-key]'); if (th) return save({ theme: th.dataset.themeKey });
      const ac = e.target.closest('[data-accent]'); if (ac) return save({ accent: ac.dataset.accent });
      const rm = e.target.closest('[data-remove]');
      if (rm) { const teams = settings.teams.slice(); teams.splice(Number(rm.dataset.remove), 1); return save({ teams }, loadSports); }
      const bg = e.target.closest('[data-big]');
      if (bg) {
        const set = new Set(settings.bigGames.leagues); set.has(bg.dataset.big) ? set.delete(bg.dataset.big) : set.add(bg.dataset.big);
        return save({ bigGames: { ...settings.bigGames, leagues: [...set] } }, loadSports);
      }
      const un = e.target.closest('#unitsPick button'); if (un) return save({ weather: { ...settings.weather, units: un.dataset.v } }, loadWeather);
      const pl = e.target.closest('[data-place]');
      if (pl) {
        const p = JSON.parse(pl.dataset.place);
        $('placeResults').innerHTML = ''; $('placeSearch').value = '';
        return save({ weather: { ...settings.weather, ...p } }, loadWeather);
      }
    });
    $('settings').addEventListener('input', e => {
      if (e.target.id === 'accentCustom') save({ accent: e.target.value });
      if (e.target.id === 'nightLevel') save({ night: { ...settings.night, level: Number(e.target.value) / 100 } });
      if (e.target.id === 'bigCount') save({ bigGames: { ...settings.bigGames, count: Number(e.target.value) } }, loadSports);
    });
    $('clock24').onchange = e => save({ clock24: e.target.checked }, loadWeather);
    $('burnIn').onchange = e => { save({ burnInShift: e.target.checked }); shiftStage(); };
    $('nightOn').onchange = e => save({ night: { ...settings.night, enabled: e.target.checked } });
    $('nightStart').onchange = e => save({ night: { ...settings.night, start: e.target.value } });
    $('nightEnd').onchange = e => save({ night: { ...settings.night, end: e.target.value } });
    $('spClientId').onchange = e => save({ spotifyClientId: e.target.value.trim() }, loadSpotify);
    $('sendSettings').onclick = async () => {
      const link = Data.settingsLink(settings);
      $('linkOut').value = link; $('linkOut').hidden = false;
      if (navigator.share) {
        try { await navigator.share({ title: 'Desk Display settings', url: link }); return; }
        catch (e) { if (e && e.name === 'AbortError') return; }
      }
      try { await navigator.clipboard.writeText(link); toast('Link copied. Send it to your other device.'); }
      catch { $('linkOut').select(); toast('Copy the link below'); }
    };
    $('usePasted').onclick = () => {
      const incoming = Data.readSettingsLink($('pasteLink').value);
      if (!incoming) return toast("That isn't a Desk Display settings link");
      $('pasteLink').value = '';
      offerImport(incoming);
    };
    $('importNo').onclick = () => $('importDlg').close();
    $('importYes').onclick = () => {
      $('importDlg').close();
      const incoming = $('importDlg').incoming;
      if (!incoming) return;
      save(incoming, () => { loadWeather(); loadSports(); loadSpotify(); });
      toast('Settings copied ✓');
    };
    $('spConnect').onclick = async () => {
      if (Spotify.connected()) { Spotify.signOut(); renderSettings(); loadSpotify(); return; }
      try { await Spotify.signIn(); } catch (e) { toast(e.message, 5000); }
    };
    let q;
    $('placeSearch').oninput = e => {
      clearTimeout(q);
      const v = e.target.value.trim();
      if (v.length < 2) { $('placeResults').innerHTML = ''; return; }
      q = setTimeout(async () => {
        const res = await Data.geocode(v).catch(() => []);
        $('placeResults').innerHTML = res.map(r => `<button data-place='${esc(JSON.stringify(r))}'>${esc(r.name)}</button>`).join('') || '<p class="hint">No matches</p>';
      }, 300);
    };
    $('leagueSel').onchange = e => loadTeamsFor(e.target.value);
    $('addTeam').onclick = () => {
      const opt = $('teamSel').selectedOptions[0];
      if (!opt || !opt.value) return;
      const t = { league: $('leagueSel').value, id: opt.value, abbr: opt.dataset.abbr, name: opt.dataset.name, logo: opt.dataset.logo || null };
      if (settings.teams.some(x => x.league === t.league && x.id === t.id)) return toast('Already added');
      save({ teams: [...settings.teams, t] }, loadSports);
      $('teamSel').value = '';
    };
  }

  // ---------- start ----------
  async function start() {
    $('btnPrev').innerHTML = GLYPHS.prev; $('btnNext').innerHTML = GLYPHS.next; $('btnPlay').innerHTML = GLYPHS.play;
    $('btnPrev').onclick = () => control('previous');
    $('btnNext').onclick = () => control('next');
    $('btnPlay').onclick = () => control('toggle');
    $('artEmpty').innerHTML = GLYPHS.spotify;
    const track = $('scoreTrack');
    ['touchstart', 'pointerdown', 'wheel'].forEach(ev => track.addEventListener(ev, () => (userTouchedAt = Date.now()), { passive: true }));
    track.addEventListener('scroll', () => { clearTimeout(renderDots.t); renderDots.t = setTimeout(renderDots, 120); }, { passive: true });
    $('clockWrap').addEventListener('dblclick', () => $('fullscreenBtn').click());
    wireSettings();

    settings = Data.loadSettings();
    Spotify.setClientId(settings.spotifyClientId);
    const signIn = await Spotify.finishSignIn();
    if (signIn === 'connected') toast('Spotify connected ✓', 4000);
    else if (signIn) toast(signIn, 6000);
    leagues = Data.leagues();
    $('leagueSel').innerHTML = leagues.map(l => `<option value="${l.key}">${esc(l.label)}</option>`).join('');
    loadTeamsFor(leagues[0] ? leagues[0].key : 'nfl');
    applyLook();

    // Opened from a settings link sent by another device?
    const fromLink = Data.readSettingsLink(location.hash);
    if (fromLink) {
      history.replaceState(null, '', location.pathname + location.search);
      offerImport(fromLink);
    }

    loadWeather(); loadSports(); loadSpotify();
    setInterval(() => tickClock(false), 1000);
    setInterval(tickProgress, 1000);
    setInterval(() => { if (document.visibilityState === 'visible') loadSpotify(); }, 4000);
    setInterval(loadWeather, 10 * 60 * 1000);
    setInterval(autoPage, 9000);
    setInterval(shiftStage, 3 * 60 * 1000);
    keepAwake();
    if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { keepAwake(); loadSpotify(); loadSports(); } });
  }
  start();
})();
