# hallucinate

hallucinate is a multiplayer WebGL2 club based on Outlaw Berlin. The main hall has two staffed bars. Push through the double doors between them and follow the grass paths to the outdoor stage and bar. The 286 guests move between dance floors, take dance breaks, order drinks, sit on couches, ride the swings, visit the WC and occasionally swim at a nearby beach. Only connected players count as online and participate in global chat.

The server picks trips and dances in `server/crowd-life.ts`. Adjust `frequency` there to change the mix of outings. Each room starts with guests already visiting the different areas. The server plans one route at a time against a shared map of the scenery and sends timed waypoints. Clients animate up to 20 guests on outings or changing spots while the other dancers stay in batches. Nudges still take effect immediately. Bartenders follow their own local routes.

The timber pavilion across from the doors has a dance floor, a staffed counter with six stools and two sofa lounges. Eleven more seating groups surround the courtyard. Approach a cushion from the front and press E or tap × to sit or stand. The couches use the CityVibe bench poses. Click or tap a drink on the shelves to post it in chat.

Follow the path to the neon WC at **−37.7, 0.1**. Walk through a cubicle door and press E or tap × to use the toilet. Repeat to stand and flush. At the sinks, use the same control to wash your hands. The door indicators turn red when someone is inside.

Each time you leave the WC, your view cycles through light trails, ripples, iridescent colors and kaleidoscope reflections. Each trip lasts five minutes and fades gradually after the first minute. Sit down to end a trip immediately, or enable **Reduce flashing lights** to skip the effects.

Follow the lawn down to the beach to change into swimwear in your outfit colours. Wade through the first two metres of shallows, then swim up to 30 metres from shore. Stop in deeper water to tread water. Return to the grass to change back.

Walk or run into one of the three large beach balls outside the club doors to send it into the air. Swimmers can volley them back toward shore. Each player simulates the flight locally. Players send their own hits. The server sends hits from passing guests. Joining players receive displaced dancers, ongoing trips and current ball positions and velocities. Balls bounce off dancers where they moved. Every five seconds the server sends a 17-byte checksum message. A client that detects drift requests the affected balls or the displaced dancers. The server saves their positions and motion in `beach-balls.sqlite` under `PARTY_STORAGE`. They pause when the last player leaves and resume when someone returns.

The venue sits 2.6 metres above the sea. [src/island.ts](src/island.ts) defines the shoreline with a closed curve through world coordinates. The beach extends 13 metres inland and the swim limit follows the nearest stretch of coast. Keep all stage and furniture footprints inside the flat lawn when moving them.

## Arrange the courtyard

Ctrl+click the rock, tree, statue, bar, WC or a couch group to open the layout preview. Drag the selection to move it. Drag empty space to orbit and scroll to zoom. Use the angle slider, ±15° buttons or numeric X, Z and angle fields for fine adjustments. Ctrl+click another object or choose it from the list. The bar carries its two lounges, which you can also select separately. The stage and club stay fixed.

**Copy positions** copies the entire layout as JSON. Replace [src/exterior-layout.json](src/exterior-layout.json) with that JSON and rebuild and restart both the client and server to publish it. Positions are in world metres and yaw is in degrees from +Z toward +X. Escape closes the editor and keeps your local changes visible until reload. Ctrl+click a moved object at its new position to keep editing. Collisions and shared gameplay still use the published layout.

## Move the outdoor stage

Edit `openAirPlacement` at the top of [src/open-air.ts](src/open-air.ts). The default screen center is at `x: 0, z: 54`, parallel to the club facade and facing the entrance. Positive Z points out of the entrance. The audience faces the screen, and `yawDegrees` points from the screen toward the audience. A heading of 0 points along +Z and 90 points along +X. The default of 180 faces the stage toward the club.

The deck, stairs, speaker stacks, lights, screen projection, dancers, collisions and sound move together. Rebuild and restart both the client and server after changing placement.

## Run locally

Use Bun 1.4 or newer, Bash, tar and a WebGL2 browser. The lockfile pins Vite 8 and the Tailwind and GLSL plugins.

```sh
bun install --frozen-lockfile
bun run dev
```

Open the URL Vite prints, normally http://localhost:5173. For a phone on the same Wi-Fi use the computer's LAN IP and Vite port. Vite proxies /api and /ws to Bun at 127.0.0.1:3001. Set PORT before starting dev if that port is in use. Keep the dev server on a trusted network.

For a production build run `bun run build` then `bun start`. Bun serves the entire app on the same origin. HOST defaults to 127.0.0.1, PORT to 3001 and PARTY_STORAGE to ./storage. The app creates its own SQLite files there. Run one Bun process per party so all guests share one WebSocket room.

## Bonfire photos

Select the camera beside the speaker to capture one frame at full device resolution. Adaptive Economy resumes on the next frame. The photo includes the scene without chat or controls. The video wall uses the current YouTube thumbnail, falling back to the stage sign if unavailable. **Discard** keeps the shot private. **Accept** sends it for a safety check and publishes it if approved.

Walk behind the far bonfire couch and press E or tap **Photos** to frame the wall. Scroll or drag up and down to see older prints. Click or tap a print to enlarge it. Use the arrows or swipe left and right to browse. Escape or × closes the print. **Copy link** shares a public WebP. **Delete** works in the browser that posted it until its site data is cleared. Admins who log in with a configured `ADMIN_PASSWORD` can delete any photo.

The public gallery keeps approved photos and thumbnails indefinitely in `$PARTY_STORAGE/photos` alongside `gallery.sqlite`. Back up this directory and monitor disk usage. Deleting a photo removes both files and disables their links. Other people may have saved copies.

Only joined players receive single-use upload tickets. Players sharing an IP address share a limit of five posts per hour and one upload at a time. The server validates JPEG and WebP uploads (12 MiB, 24 megapixels and 8192 pixels per side at most), re-encodes them and sends the image to OpenAI Moderations. Publishing requires `OPENAI_API_KEY` even in development. If the check is unavailable, the player can retry. Tickets and safety checks cannot prove a browser image came from the game.

## Nicknames and chat

Set `OPENAI_API_KEY` in the server's project-root `.env` and restart Bun. The packaged `party.service` uses `/srv/party/.env` instead. Keep the key on the server. Production requires it to approve nicknames and chat. For local development, `bun run dev` skips text moderation when the key is absent.

The server checks nicknames before players join or rename themselves. It sends each chat message to [OpenAI Moderations](https://developers.openai.com/api/docs/guides/moderation) on its own and with up to three previous approved messages from the same connection. Flagged names prompt another choice. Flagged messages appear only to their sender and never enter shared history.

The server retries temporary rate limits, network errors and service failures up to three times within 20 seconds. It respects OpenAI's requested wait time. If the check still fails, chat stays private and players can retry their nickname.

## Controls

| Action | Keyboard / mouse | Phone |
| --- | --- | --- |
| Move | WASD, IJKL or arrow keys | Left joystick |
| Walk to a point | Click the floor | Tap the floor |
| Orbit and zoom | Drag and scroll | Drag and pinch |
| Jump | Space or B | Triangle |
| Blow bubbles / throw foam | Hold C / V, orbit to aim | Hold the bubbles / foam button |
| Next dance, sit or stand at a stool, sofa or the tree swing | E | Cross |
| Previous, toggle or next dance | Bottom controls | Bottom controls |
| Avatar and nickname | Click portrait | Portrait |
| Pause / resume | P | Resume button when paused |
| Order at a bar | Click a shelf emoji | Tap a shelf emoji |
| Global chat | Enter to type or send, Esc to close | Speech bubble and send |
| Music | Speaker | Speaker |
| Take a photo | Camera beside the speaker | Camera beside the speaker |
| Switch between dusk and night | Moon or sunset | Moon or sunset |

The sky icon shows the current mode. The moon means night and the sunset means dusk. Select it to switch modes. Your browser remembers the setting.

**Pause graphics when away** is on by default in Settings. When the tab loses focus, rendering stops and music keeps playing. Rendering resumes when you return. Press P to pause both graphics and music.

Settings also includes a frame counter and a **Reduce flashing lights** option. Both stages use strobe lights. Reduced flashing keeps the colored lights steady, including the windows, and turns off lasers, sky beams and star twinkling. The system reduced-motion preference enables reduced flashing on first use. Your position, nickname, outfit, saved looks and dance are local to this browser. Names are self-selected. Selecting a drink posts its emoji in chat and above your avatar. Global chat is public and the server keeps the latest 100 messages. There is no account system or moderation dashboard.

## Music and synchronization

Both stages use the HÖR Berlin playlist. Each stage has its own shuffle, saved start time and queue in SQLite. The server sends both music schedules together. Each client times its dance animations, lights and club windows to playback. Crossing the threshold switches the YouTube player to the corresponding set at full volume, with no fade or distance attenuation. Muting with the speaker button applies to both stages. Tap the speaker or the YouTube play control if autoplay is blocked. An unavailable embed can cause that client to try another queued set. If playback fails the stage continues with an animated sign and the speaker offers retry. YouTube access, embed permissions and browser media rules still apply. hallucinate does not host recordings.

Movement uses Berlin's versioned binary WebSocket packets, a join snapshot, changed state at up to 15 Hz, interpolation, heartbeat and automatic reconnection. Chat appears over the sender for four seconds. The production reverse proxy needs to forward the original Host and WebSocket upgrade.

## Admin mode

Press the backtick key (<kbd>&#96;</kbd>) during play to open **Admin mode**. Enter the password if prompted. Escape closes the panel. Access lasts until you disconnect or reload.

**Next video** starts the next queued set at 1:00 for everyone at your current stage and permanently blacklists the skipped video on both stages. The other stage keeps playing its current set. The server stores skipped IDs in the `video_blacklist` table in `$PARTY_STORAGE/berghain-playback/state.sqlite`. It filters both saved queues, new shuffles and fallback videos. If the list covers the whole playlist, the stages show their animated signs.

Set `ADMIN_PASSWORD` in the project root `.env` and restart Bun to require a password. **If the variable is missing or empty, anyone can skip and blacklist videos.** For the systemd deployment, set it in `/srv/party/.env` on the host and restart `party.service`. Keep that file private and outside the release archive.

## Checks and performance

* `bun test` exercises real Bun sockets, protocol validation, chat, movement, appearance updates and SQLite persistence in a temporary directory.
* `bun run test:browser` builds and launches a temporary production server and installed Google Chrome. It uses a desktop and a touch-emulated phone. The default run blocks the external YouTube script so it can also test the failure path.
* After `bun run build`, run `bun scripts/photo-check.mjs` to test capture, publishing and the photo wall on desktop and a touch-emulated phone. The check uses temporary storage, a simulated video player, a test thumbnail and mocked moderation.
* `bun run bench` adds two 360-frame samples on a single 1366×768 desktop after the second client leaves. Use `STAGE=open-air` to run the browser checks or benchmark at the outdoor stage. The outdoor benchmark also measures a 4.2-second run through the crowd while jumping and firing bubbles and foam. It reports frames over 25 ms and outgoing crowd nudge packets. Set GUESTS=24 to simulate 24 dancing WebSocket guests and LIVE_MUSIC=1 to allow YouTube requests. The output includes whether the video wall was visible at the end of each sample. Set SHOTS to an existing directory for screenshots.

Use `?fps` to see frame rate and internal resolution. Adaptive Economy is enabled by default and saved in this browser. Turn it off in Settings for full device resolution. When enabled it caps the framebuffer at about 1.05 million pixels, reduces resolution under sustained load down to 65% of that starting scale, and recovers when there is headroom. `?fps&native` starts at full resolution for comparisons. The renderer uses full-detail avatars at every distance, instanced body parts and indexed crowd meshes shared between dance samples. Closed doors let the renderer skip drawing the indoor crowd and beams when the camera is outside. The windows use the same fixture data and song clock, even beyond earshot.

## Deploy on Linux

1. Run `bun run package` from a clean checkout. It tests, type-checks, builds and writes party.tar.gz. This includes the corresponding source archive available at /api/source. Keep local secrets outside the source directories.
2. On the host, install Bun as /usr/local/bin/bun, systemd, curl, tar and Caddy. Copy party.tar.gz and deploy/release.sh to the host. Run `sudo bash release.sh /path/to/party.tar.gz`. The script installs party.service, switches /srv/party/current to the new release and checks http://127.0.0.1:3041/api/health. A failed health check restores the previous release if available.
3. Point the domain's DNS to the host. Include deploy/Caddyfile in the host Caddy configuration, replacing `{$PARTY_DOMAIN}` with the domain or setting PARTY_DOMAIN in Caddy's service environment. Validate and reload Caddy. Allow inbound HTTP and HTTPS. Keep port 3041 on loopback.
4. Check /api/health, /api/source, music playback and two simultaneous clients over HTTPS. The service uses a systemd dynamic user and persists the playback queue and chat under /var/lib/party across releases. Stop the service before copying those databases for a cold backup.

The release tarball runs without a node_modules directory. The server uses Bun's built-in SQLite and WebSocket support. See [credits](CREDITS.md) and [license](LICENSE).
