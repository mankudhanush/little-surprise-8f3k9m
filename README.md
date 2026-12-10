# Birthday Drone Light Show

An interactive, offline-ready HTML5 Canvas 2D drone light show built with vanilla HTML, CSS, and JavaScript. Thousands of glowing dots fly into the night sky, form a rotating 3D sphere, dissolve into a swirling cloud, ripple into a dotted portrait from a photo, spell out her name and "HAPPY BIRTHDAY", burst with fireworks, and reveal a personal birthday message card.

---

## Quick Start (Recommended: Local Server)

Because browsers block `getImageData` pixel sampling on `file://` URLs unless embedded data is used, serving the folder over localhost is recommended:

### Option A — Python
```bash
python3 -m http.server 8000
```
Then open `http://localhost:8000` in your browser (or open it on your phone over the same Wi-Fi using your computer's local IP).

### Option B — Node (`serve`)
```bash
npx serve .
```

### Option C — Double-click `index.html` (`file://`)
This repository already includes `assets/photo-data.js` generated from the current photo, so double-clicking `index.html` works offline out of the box without a server.

If you replace the photo and want double-clicking `index.html` to keep working, regenerate `assets/photo-data.js`:
```bash
node scripts/make-photo-data.js your-photo.jpg
```
*(Or with Python 3: `python3 scripts/make-photo-data.py your-photo.jpg`)*

---

## How to Customize (`CONFIG` in `js/main.js`)

Open `js/main.js` and edit the `CONFIG` object at the top:

- **Name, Age, Sender & Message**:
  - `sisterName`: Her name (shown in dots beneath the portrait and on the start/finale screens).
  - `age`: Optional age turning (e.g. `'16'`), or `''` to omit.
  - `senderName`: Your name/signature on the final card.
  - `message`: Your birthday message.
- **Photo**:
  - Put your photo in this folder (or `assets/`), update `photoPath` in `CONFIG`, and optionally run `node scripts/make-photo-data.js your-photo.jpg` if opening via `file://`.
- **Optional Music**:
  - Place a royalty-free audio file at `assets/music.mp3` (it will automatically fade in on tap, loop, and enable the Mute toggle). If missing, the show stays silent without errors.
- **Colors & Look**:
  - `colorMode`: `'warm'` (default warm white, peach, gold), `'photo'` (real photo colors), or `'mono'`.
  - `revealRealPhoto`: `false` by default; set `true` to gently crossfade the dots into the real photo during the finale.
- **Portrait Sampling & Timing**:
  - Tune `photoContrast`, `photoGamma`, `edgeBoost`, `bgRemovalSensitivity`, `hairRimStrength`, `maxParticlesMobile`, `maxParticlesDesktop`, and `timeline.*` durations.

### Debug Mode
Append `?debug=1` to the URL (e.g. `http://localhost:8000/?debug=1`) to view live FPS, particle count, adaptive quality scale, current timestamp/phase, and quick-jump buttons to inspect any stage (`Stream`, `Sphere`, `Swirl`, `Portrait`, `Name+HB`, `Finale`).

---

## Free Hosting & Privacy Note

Because this page contains a personal photo, **always publish it as an unlisted/unindexed link** and avoid sharing the URL publicly. The page already includes `<meta name="robots" content="noindex, nofollow">` and a neutral title/favicon so link previews do not spoil the surprise.

### 1. Netlify Drop (Easiest)
1. Go to [app.netlify.com/drop](https://app.netlify.com/drop) (sign in to a free account).
2. Drag and drop this entire project folder.
3. Netlify gives you a private random URL (e.g. `https://random-words-1234.netlify.app`) to text to her.

### 2. Vercel
```bash
npx vercel --prod
```
Keep the project private/unlisted and share only the generated link.

### 3. GitHub Pages
1. Create a **private** or **unlisted** repository (note: free GitHub Pages sites are publicly reachable if someone guesses the URL, so use Netlify Drop or Vercel if you want stricter obscurity, or remove the page after her birthday).
2. Push this folder and enable **Pages -> Deploy from branch (`main`)**.
