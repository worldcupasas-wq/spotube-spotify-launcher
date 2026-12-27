export const SPOTIFY_API = "https://api.spotify.com/v1";
export const AUTH_ENDPOINT = "https://accounts.spotify.com/authorize";
export const TOKEN_ENDPOINT = "https://accounts.spotify.com/api/token";
export const SCOPES = [
  "user-read-private",
  "user-read-playback-state",
  "user-modify-playback-state",
  "user-read-currently-playing",
].join(" ");

export function redirectUri(locationLike = window.location) {
  return `${locationLike.origin}${locationLike.pathname}`;
}

export function base64UrlEncode(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export async function createPkcePair(cryptoApi = globalThis.crypto) {
  const random = new Uint8Array(64);
  cryptoApi.getRandomValues(random);
  const verifier = base64UrlEncode(random);
  const digest = await cryptoApi.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return { verifier, challenge: base64UrlEncode(new Uint8Array(digest)) };
}

export function spotifyUrl(path, params = {}) {
  const url = new URL(`${SPOTIFY_API}${path}`);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") {
      url.searchParams.set(key, String(value));
    }
  }
  return url;
}

export async function responseError(response) {
  let detail = "";
  try {
    const payload = await response.json();
    detail = payload?.error?.message || payload?.error_description || "";
  } catch {
    // Spotify may return an empty response for errors such as HTTP 204.
  }

  if (response.status === 403) {
    return detail || "Spotify denied playback. Check that your account has Premium and that a Spotify device is available.";
  }
  if (response.status === 404) {
    return detail || "No active Spotify device was found. Open Spotify, start a device, then refresh the device list.";
  }
  return detail || `Spotify request failed (HTTP ${response.status}).`;
}
