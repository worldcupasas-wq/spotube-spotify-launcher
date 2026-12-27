import test from "node:test";
import assert from "node:assert/strict";
import { createPkcePair, redirectUri, spotifyUrl } from "../src/spotify.js";

test("PKCE creates a random verifier and an S256-compatible challenge", async () => {
  const pair = await createPkcePair();
  assert.match(pair.verifier, /^[A-Za-z0-9_-]{80,90}$/);
  assert.match(pair.challenge, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(pair.verifier, pair.challenge);
});

test("Spotify API URL encodes query parameters", () => {
  const url = spotifyUrl("/search", { q: "Björk & Co", type: "track", omitted: "" });
  assert.equal(url.origin, "https://api.spotify.com");
  assert.equal(url.pathname, "/v1/search");
  assert.equal(url.searchParams.get("q"), "Björk & Co");
  assert.equal(url.searchParams.get("type"), "track");
  assert.equal(url.searchParams.has("omitted"), false);
});

test("redirect URI includes the deployed app path and omits callback query", () => {
  assert.equal(
    redirectUri({ origin: "https://example.github.io", pathname: "/launcher/" }),
    "https://example.github.io/launcher/",
  );
});
