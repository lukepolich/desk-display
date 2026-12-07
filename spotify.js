/* Spotify from the phone itself: Authorization Code with PKCE (no client secret needed).
   Spotify sends you back to this same page with ?code=..., which finishSignIn() swaps for tokens.
   Tokens stay in this browser's localStorage. */
(() => {
  const TOKENS = 'desk-spotify';
  const PENDING = 'desk-spotify-pending';
  const SCOPES = 'user-read-currently-playing user-read-playback-state user-modify-playback-state';

  function redirectUri() {
    // The page's own address, without index.html, query or hash. Spotify only accepts
    // http for 127.0.0.1, so local testing must use that rather than "localhost".
    return location.origin + location.pathname.replace(/index\.html$/, '');
  }

  const b64url = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const randomString = n => b64url(crypto.getRandomValues(new Uint8Array(n)));

  let tokens = null;
  try { tokens = JSON.parse(localStorage.getItem(TOKENS) || 'null'); } catch {}
  let clientId = '';

  function setClientId(id) {
    if (id !== clientId && clientId) signOut();   // a different app's tokens don't carry over
    clientId = id || '';
  }
  function signOut() { tokens = null; localStorage.removeItem(TOKENS); }
  const connected = () => !!(tokens && tokens.refresh_token);

  async function signIn() {
    if (!clientId) throw new Error('Add your Spotify Client ID first');
    if (!crypto.subtle) throw new Error('Spotify sign-in needs a secure (https) address');
    const verifier = randomString(48);
    const state = randomString(16);
    localStorage.setItem(PENDING, JSON.stringify({ verifier, state, clientId }));
    const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
    const q = new URLSearchParams({
      client_id: clientId, response_type: 'code', redirect_uri: redirectUri(), scope: SCOPES,
      state, code_challenge_method: 'S256', code_challenge: challenge,
    });
    location.assign('https://accounts.spotify.com/authorize?' + q);
  }

  async function tokenRequest(params) {
    const r = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: clientId, ...params }),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error_description || d.error || `Spotify said ${r.status}`);
    tokens = {
      access_token: d.access_token,
      refresh_token: d.refresh_token || (tokens && tokens.refresh_token),
      expires_at: Date.now() + (d.expires_in - 60) * 1000,
    };
    localStorage.setItem(TOKENS, JSON.stringify(tokens));
  }

  // Call once on page load. Returns 'connected', an error message, or null if this isn't a Spotify return.
  async function finishSignIn() {
    const url = new URL(location.href);
    const code = url.searchParams.get('code'), state = url.searchParams.get('state'), error = url.searchParams.get('error');
    if (!code && !error) return null;
    history.replaceState(null, '', redirectUri());
    let pending = null;
    try { pending = JSON.parse(localStorage.getItem(PENDING) || 'null'); } catch {}
    localStorage.removeItem(PENDING);
    if (error) return `Spotify sign-in was cancelled (${error})`;
    if (!pending || pending.state !== state) return 'Spotify sign-in expired. Try again.';
    clientId = pending.clientId;
    try {
      await tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: redirectUri(), code_verifier: pending.verifier });
      return 'connected';
    } catch (e) {
      return 'Spotify sign-in failed: ' + e.message;
    }
  }

  function fail(code, message) { const e = new Error(message || code); e.code = code; return e; }

  async function call(method, path, retried) {
    if (!clientId || !connected()) throw fail('not_connected');
    if (Date.now() > tokens.expires_at) {
      try { await tokenRequest({ grant_type: 'refresh_token', refresh_token: tokens.refresh_token }); }
      catch (e) { if (/invalid_grant|revoked/i.test(e.message)) signOut(); throw fail(connected() ? 'error' : 'not_connected', e.message); }
    }
    const r = await fetch('https://api.spotify.com/v1' + path, { method, headers: { Authorization: 'Bearer ' + tokens.access_token } });
    if (r.status === 401 && !retried) { tokens.expires_at = 0; return call(method, path, true); }
    if (r.status === 204) return null;
    const text = await r.text();
    let body = null; try { body = text ? JSON.parse(text) : null; } catch {}
    if (!r.ok) throw fail(r.status === 403 ? 'premium' : r.status === 404 ? 'no_device' : r.status === 429 ? 'slow_down' : 'error', body && body.error && body.error.message);
    return body;
  }

  async function nowPlaying() {
    const p = await call('GET', '/me/player?additional_types=episode');
    if (!p || !p.item) return { playing: false };
    const it = p.item;
    const images = (it.album && it.album.images) || it.images || (it.show && it.show.images) || [];
    return {
      playing: !!p.is_playing,
      title: it.name,
      artist: it.artists ? it.artists.map(a => a.name).join(', ') : (it.show && it.show.name) || '',
      art: images[0] ? images[0].url : null,
      progress: p.progress_ms, duration: it.duration_ms,
      device: p.device ? p.device.name : null,
      at: Date.now(),
    };
  }

  const ACTIONS = { play: ['PUT', '/me/player/play'], pause: ['PUT', '/me/player/pause'], next: ['POST', '/me/player/next'], previous: ['POST', '/me/player/previous'] };
  async function control(action) {
    const a = ACTIONS[action];
    if (!a) throw fail('error', 'unknown action');
    await call(a[0], a[1]);
  }

  window.Spotify = { redirectUri, setClientId, signIn, signOut, finishSignIn, connected, nowPlaying, control };
})();
