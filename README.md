# Flingster Member Access — Extension

Chrome/Opera (Manifest V3) extension. Enter your access password → it calls the
access endpoint (the Cloudflare Worker / this project's backend) → on success it
writes the returned token into the Flingster `Member` cookie.

## Configure

Edit `WORKER_URL` at the top of `popup.js`:

- Local dev: `http://localhost:8787` (the backend in `../Backend`)
- Production: your hosted backend URL

If you change `WORKER_URL`, also make sure the matching origin is listed under
`host_permissions` in `manifest.json`.

The "📅 Book your access code" link at the bottom of the popup points to your
booking site (`http://localhost:5173` by default). Update the `booking-link`
href in `popup.html` to your hosted frontend URL when you deploy.

## Install (unpacked)

1. Open `chrome://extensions`
2. Turn on **Developer Mode** (top-right)
3. Click **Load unpacked**
4. Select this `extension/` folder
5. Pin it from the 🧩 puzzle icon

## Use

1. Click the extension icon
2. Enter the access password you got after booking a slot
3. Click **Authenticate** → green ✅ means the `Member` cookie is set

## Notes

- `Remember password` stores it locally via `chrome.storage.local`.
- `Clear Session & Cookie` removes the cookie and saved password.
- In the backend's default `FLINGSTER_MODE=mock`, the token is a fake session
  for testing the flow — it will not authenticate against the real flingster.com.
  Switch the backend to `pool` or `ondemand` for real sessions.
