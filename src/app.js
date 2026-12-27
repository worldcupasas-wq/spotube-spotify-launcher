import {
  AUTH_ENDPOINT,
  SCOPES,
  TOKEN_ENDPOINT,
  createPkcePair,
  redirectUri,
  responseError,
  spotifyUrl,
} from "./spotify.js";

const CLIENT_ID_KEY = "spotubeLauncher.clientId";
const SESSION_KEY = "spotubeLauncher.oauth";
const TOKEN_KEY = "spotubeLauncher.tokens";
const $ = (selector) => document.querySelector(selector);

const elements = {
  accountName: $("#account-name"),
  clientId: $("#client-id"),
  connect: $("#connect-button"),
  connectionLabel: $("#connection-label"),
  deviceSelect: $("#device-select"),
  disconnect: $("#disconnect-button"),
  elapsed: $("#elapsed-time"),
  nowArtist: $("#now-artist"),
  nowArt: $("#now-art"),
  nowTitle: $("#now-title"),
  playbackState: $("#playback-state"),
  player: $("#player-panel"),
  progress: $("#progress-fill"),
  redirectUri: $("#redirect-uri"),
  results: $("#search-results"),
  saveClientId: $("#save-client-id"),
  searchForm: $("#search-form"),
  searchHint: $("#search-hint"),
  searchInput: $("#search-input"),
  setup: $("#setup-panel"),
  toast: $("#toast"),
  toggle: $("#toggle-button"),
  total: $("#total-time"),
};

let tokens = readSession(TOKEN_KEY);
let toastTimeout;
let pollTimeout;
let nowPlayingTrack = null;
let playbackProgress = 0;
let progressUpdatedAt = Date.now();
let isPlaying = false;

function readSession(key) {
  try {
    return JSON.parse(sessionStorage.getItem(key) || "null");
  } catch {
    return null;
  }
}

function showToast(message, isError = false) {
  elements.toast.textContent = message;
  elements.toast.classList.toggle("error", isError);
  elements.toast.classList.remove("hidden");
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => elements.toast.classList.add("hidden"), 6500);
}

function setConnected(connected, name = "") {
  elements.connectionLabel.textContent = connected ? "Spotify connected" : "Not connected";
  document.querySelector(".status-dot").classList.toggle("connected", connected);
  elements.accountName.textContent = name;
  elements.connect.classList.toggle("hidden", connected);
  elements.disconnect.classList.toggle("hidden", !connected);
  elements.player.classList.toggle("hidden", !connected);
  elements.setup.classList.toggle("hidden", connected);
  elements.playbackState.textContent = connected ? "Waiting for Spotify" : "Not connected";
}

function storeTokens(payload, previous = tokens) {
  tokens = {
    access_token: payload.access_token,
    refresh_token: payload.refresh_token || previous?.refresh_token,
    expires_at: Date.now() + (payload.expires_in || 3600) * 1000,
  };
  sessionStorage.setItem(TOKEN_KEY, JSON.stringify(tokens));
}

async function exchangeCode(code, verifier, clientId) {
  const response = await fetch(TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri(),
      code_verifier: verifier,
    }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error_description || payload.error || `Spotify sign-in failed (HTTP ${response.status}).`);
  }
  storeTokens(payload, null);
}

async function refreshAccessToken() {
  const clientId = localStorage.getItem(CLIENT_ID_KEY);
  if (!clientId || !tokens?.refresh_token) throw new Error("Spotify session expired. Connect again.");
  const response = await fetch(TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      grant_type: "refresh_token",
      refresh_token: tokens.refresh_token,
    }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error_description || "Spotify session expired. Connect again.");
  }
  storeTokens(payload);
}

async function ensureFreshToken() {
  if (!tokens?.access_token) throw new Error("Connect your Spotify account first.");
  if (tokens.expires_at < Date.now() + 60_000) await refreshAccessToken();
}

async function api(path, { method = "GET", params, body, retry = true } = {}) {
  await ensureFreshToken();
  const response = await fetch(spotifyUrl(path, params), {
    method,
    headers: {
      Authorization: `Bearer ${tokens.access_token}`,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

  if (response.status === 401 && retry) {
    await refreshAccessToken();
    return api(path, { method, params, body, retry: false });
  }
  if (!response.ok && response.status !== 204) {
    throw new Error(await responseError(response));
  }
  if (response.status === 204) return null;
  return response.json();
}

async function connect() {
  const clientId = localStorage.getItem(CLIENT_ID_KEY)?.trim();
  if (!clientId) {
    showToast("Save your Spotify Client ID first.", true);
    elements.clientId.focus();
    return;
  }
  if (!window.isSecureContext) {
    showToast("Spotify sign-in requires HTTPS. Open this app from its GitHub Pages URL or localhost.", true);
    return;
  }

  const { verifier, challenge } = await createPkcePair();
  const state = crypto.randomUUID();
  sessionStorage.setItem(SESSION_KEY, JSON.stringify({ verifier, state }));
  const params = new URLSearchParams({
    client_id: clientId,
    response_type: "code",
    redirect_uri: redirectUri(),
    code_challenge_method: "S256",
    code_challenge: challenge,
    state,
    scope: SCOPES,
  });
  window.location.assign(`${AUTH_ENDPOINT}?${params}`);
}

async function finishAuthorization() {
  const params = new URLSearchParams(window.location.search);
  const code = params.get("code");
  const returnedState = params.get("state");
  const authError = params.get("error");
  if (!code && !authError) return;

  history.replaceState({}, document.title, redirectUri());
  if (authError) throw new Error(`Spotify authorization was not completed: ${authError}`);

  const saved = readSession(SESSION_KEY);
  sessionStorage.removeItem(SESSION_KEY);
  if (!saved?.verifier || returnedState !== saved.state) {
    throw new Error("Spotify sign-in state could not be verified. Please connect again.");
  }
  const clientId = localStorage.getItem(CLIENT_ID_KEY);
  if (!clientId) throw new Error("Client ID is missing. Save it and connect again.");
  await exchangeCode(code, saved.verifier, clientId);
}

async function loadProfile() {
  const profile = await api("/me");
  setConnected(true, profile.display_name || profile.id);
  await refreshDevices();
  await updateNowPlaying();
  schedulePoll();
}

async function refreshDevices() {
  const data = await api("/me/player/devices");
  const selected = elements.deviceSelect.value;
  elements.deviceSelect.replaceChildren(new Option("Choose a Spotify device…", ""));
  for (const device of data.devices || []) {
    const label = `${device.name}${device.is_active ? " · active" : ""}${device.is_restricted ? " · restricted" : ""}`;
    elements.deviceSelect.add(new Option(label, device.id));
    if (device.id === selected || (!selected && device.is_active)) {
      elements.deviceSelect.value = device.id;
    }
  }
  if (!data.devices?.length) {
    showToast("No Spotify devices found. Open Spotify on this PC or another device, sign in, then refresh the list.", true);
  }
}

function formatTime(ms) {
  const seconds = Math.floor(Math.max(0, ms) / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function renderNowPlaying(item, state) {
  nowPlayingTrack = item?.type === "track" ? item : null;
  playbackProgress = state?.progress_ms || 0;
  progressUpdatedAt = Date.now();
  isPlaying = Boolean(state?.is_playing);
  elements.toggle.textContent = isPlaying ? "Ⅱ" : "▶";
  elements.playbackState.textContent = isPlaying ? "Playing" : nowPlayingTrack ? "Paused" : "Nothing playing";

  if (!nowPlayingTrack) {
    elements.nowTitle.textContent = "Nothing playing";
    elements.nowArtist.textContent = "Start a track on a Spotify device.";
    elements.nowArt.replaceChildren(document.createTextNode("♫"));
    elements.progress.style.width = "0%";
    elements.elapsed.textContent = "0:00";
    elements.total.textContent = "0:00";
    return;
  }

  elements.nowTitle.textContent = nowPlayingTrack.name;
  elements.nowArtist.textContent = nowPlayingTrack.artists.map((artist) => artist.name).join(", ");
  const image = nowPlayingTrack.album?.images?.[0]?.url;
  if (image) {
    const img = document.createElement("img");
    img.src = image;
    img.alt = "";
    elements.nowArt.replaceChildren(img);
  }
  elements.total.textContent = formatTime(nowPlayingTrack.duration_ms);
  updateProgressUi();
}

function updateProgressUi() {
  if (!nowPlayingTrack) return;
  const current = Math.min(
    nowPlayingTrack.duration_ms,
    playbackProgress + (isPlaying ? Date.now() - progressUpdatedAt : 0),
  );
  const percent = nowPlayingTrack.duration_ms ? (current / nowPlayingTrack.duration_ms) * 100 : 0;
  elements.progress.style.width = `${percent}%`;
  elements.elapsed.textContent = formatTime(current);
}

async function updateNowPlaying() {
  const state = await api("/me/player");
  renderNowPlaying(state?.item, state);
}

function schedulePoll() {
  clearTimeout(pollTimeout);
  pollTimeout = setTimeout(async () => {
    try {
      await updateNowPlaying();
    } catch (error) {
      if (error.message.includes("Connect your Spotify") || error.message.includes("session expired")) {
        disconnect(false);
        showToast(error.message, true);
        return;
      }
      showToast(error.message, true);
    }
    updateProgressUi();
    schedulePoll();
  }, 5000);
}

function makeTrackRow(track) {
  const row = document.createElement("article");
  row.className = "track-row";
  const image = document.createElement("img");
  image.className = "track-art";
  image.alt = "";
  image.src = track.album?.images?.at(-1)?.url || track.album?.images?.[0]?.url || "";

  const metadata = document.createElement("div");
  metadata.className = "track-meta";
  const title = document.createElement("strong");
  title.textContent = track.name;
  const artists = document.createElement("span");
  artists.textContent = track.artists.map((artist) => artist.name).join(", ");
  metadata.append(title, artists);

  const duration = document.createElement("span");
  duration.className = "track-duration";
  duration.textContent = formatTime(track.duration_ms);

  const play = document.createElement("button");
  play.className = "track-play";
  play.type = "button";
  play.textContent = "▶";
  play.setAttribute("aria-label", `Play ${track.name}`);
  play.addEventListener("click", () => playTrack(track, play));
  row.append(image, metadata, duration, play);
  return row;
}

async function searchTracks(query) {
  elements.results.replaceChildren();
  elements.searchHint.textContent = "Searching Spotify…";
  const result = await api("/search", { params: { q: query, type: "track", limit: 20 } });
  const tracks = result.tracks?.items || [];
  elements.searchHint.textContent = tracks.length ? `${tracks.length} results` : "No tracks found.";
  elements.results.replaceChildren(...tracks.map(makeTrackRow));
}

async function playTrack(track, button) {
  const deviceId = elements.deviceSelect.value;
  if (!deviceId) {
    showToast("Choose a Spotify device first. Open Spotify and refresh the device list.", true);
    return;
  }
  button.disabled = true;
  try {
    await api("/me/player/play", {
      method: "PUT",
      params: { device_id: deviceId },
      body: { uris: [track.uri] },
    });
    showToast(`Sent “${track.name}” to Spotify. Listening history is recorded by Spotify as you actually listen.`);
    await updateNowPlaying();
  } catch (error) {
    showToast(error.message, true);
  } finally {
    button.disabled = false;
  }
}

async function togglePlayback() {
  try {
    const deviceId = elements.deviceSelect.value;
    if (!deviceId) throw new Error("Choose an available Spotify device first.");
    await api(isPlaying ? "/me/player/pause" : "/me/player/play", {
      method: "PUT",
      params: { device_id: deviceId },
    });
    await updateNowPlaying();
  } catch (error) {
    showToast(error.message, true);
  }
}

async function skip(path) {
  try {
    const deviceId = elements.deviceSelect.value;
    if (!deviceId) throw new Error("Choose an available Spotify device first.");
    await api(path, { method: "POST", params: { device_id: deviceId } });
    setTimeout(() => updateNowPlaying().catch((error) => showToast(error.message, true)), 800);
  } catch (error) {
    showToast(error.message, true);
  }
}

function disconnect(clearClientId = false) {
  clearTimeout(pollTimeout);
  tokens = null;
  sessionStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(SESSION_KEY);
  setConnected(false);
  elements.accountName.textContent = "";
  elements.deviceSelect.replaceChildren(new Option("Find a Spotify device…", ""));
  renderNowPlaying(null, null);
  if (clearClientId) localStorage.removeItem(CLIENT_ID_KEY);
}

elements.redirectUri.textContent = redirectUri();
elements.clientId.value = localStorage.getItem(CLIENT_ID_KEY) || "";
elements.saveClientId.addEventListener("click", () => {
  const clientId = elements.clientId.value.trim();
  if (clientId.length < 10) {
    showToast("That Client ID looks too short. Copy it from your Spotify Developer app.", true);
    return;
  }
  localStorage.setItem(CLIENT_ID_KEY, clientId);
  showToast("Client ID saved in this browser.");
});
elements.connect.addEventListener("click", () => connect().catch((error) => showToast(error.message, true)));
elements.disconnect.addEventListener("click", () => disconnect());
$("#refresh-devices").addEventListener("click", () => refreshDevices().catch((error) => showToast(error.message, true)));
elements.searchForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const query = elements.searchInput.value.trim();
  if (query) searchTracks(query).catch((error) => showToast(error.message, true));
});
elements.toggle.addEventListener("click", togglePlayback);
$("#previous-button").addEventListener("click", () => skip("/me/player/previous"));
$("#next-button").addEventListener("click", () => skip("/me/player/next"));
setInterval(updateProgressUi, 1000);

async function initialize() {
  try {
    await finishAuthorization();
    if (tokens?.access_token) {
      await loadProfile();
    } else {
      setConnected(false);
    }
  } catch (error) {
    disconnect(false);
    showToast(error.message, true);
  }
}

if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  navigator.serviceWorker.register("./sw.js").catch((error) => console.warn("Offline shell registration failed", error));
}
initialize();
