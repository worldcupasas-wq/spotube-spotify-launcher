# Spotube Spotify Launcher

An open-source, installable Windows-friendly web app for browsing Spotify's catalog and controlling playback on an official Spotify player. Spotify handles playback and records eligible listens to its own history; this app never simulates plays or submits fake scrobbles.

## Try it

After GitHub Pages deploys, open:

<https://worldcupasas-wq.github.io/spotube-spotify-launcher/>

In Edge or Chrome on Windows, choose **Install this site as an app** from the browser menu to add it to Start.

## Set up Spotify sign-in

1. Create an app in the [Spotify Developer Dashboard](https://developer.spotify.com/dashboard).
2. In the app settings, add this exact Redirect URI:

   `https://worldcupasas-wq.github.io/spotube-spotify-launcher/`

3. Copy the app's **Client ID** into the launcher and save it.
4. Select **Connect Spotify** and approve the requested playback and profile permissions.
5. Open Spotify on the device where you want audio to play, then refresh the device list and select that device.
6. Search for a track and press its play button.

The app uses Spotify's Authorization Code with PKCE flow. It does not need a client secret and does not collect your Spotify password. The Client ID is public by design; tokens stay in this browser's session storage.

## Important limitations

- Playback is performed by Spotify's official app/player through Spotify's Web API. Tracks played in other apps are not reported by this launcher.
- Spotify playback control generally requires Spotify Premium, an available Spotify Connect device, and developer-app access for the account. Spotify may change its API access and developer-mode eligibility.
- Spotify, not this app, determines when eligible listening appears in Now Playing or listening history. The app cannot force instant history updates.
- If Spotify returns `403`, check Premium and the developer app's allowed users. If no device appears, open Spotify on a device and refresh.
- This is a browser-based installable app/PWA, not a native Windows executable.

## Development

No build step or package install is required. Serve the repository over HTTPS or localhost (OAuth does not work from `file://`):

```bash
python -m http.server 8000
```

Open `http://localhost:8000/`, and add that exact URL as a redirect URI in your Spotify Developer app when testing locally.

Run the tests with Node.js 20 or newer:

```bash
npm test
```

## License

MIT. See [LICENSE](LICENSE).
