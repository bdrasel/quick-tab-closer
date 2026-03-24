# Quick Tab Closer

Advanced Chrome extension for controlling tab overload and reducing memory usage.

## Features

- Auto-close tabs when a window exceeds your tab limit
- Mark tabs as **Important** (never auto-close)
- Lock/unlock current tab
- Close tabs to the left, right, or all other tabs in one click
- Close tabs from the same site as the current tab
- Close duplicate tabs
- Close inactive tabs by hour threshold
- Free RAM by discarding inactive tabs
- Restore last closed tab/session
- Protect domains from auto-close (e.g., `gmail.com`, `github.com`)
- Keep pinned tabs safe
- Protect tabs that are currently playing audio

## Install (Local)

1. Open `chrome://extensions`
2. Enable **Developer mode**
3. Click **Load unpacked**
4. Select this folder:
   - `/home/vg/Desktop/Chrome Extension/quick-tab-closer`

## Usage

- Click extension icon to open popup actions
- Use **Mark as Important** for tabs you never want auto-closed
- Use the stat cards to see how many tabs are closable, duplicated, or from the same site
- Open **Advanced Settings** to set:
  - Tab limit per window
  - Inactive hours
  - Protected domains
  - Auto-enforce tab limit
  - Keep pinned tabs
  - Keep audible tabs

## Permissions

- `tabs`: manage and inspect tabs
- `storage`: save extension settings and protected lists
- `sessions`: restore recently closed tab/session

## Project Structure

- `manifest.json` - extension config
- `background.js` - core tab management logic
- `popup.html`, `popup.js` - popup UI and actions
- `options.html`, `options.js` - settings page
- `style.css` - popup styles

## Publish to Chrome Web Store

1. Increase `version` in `manifest.json`
2. Zip extension files
3. Upload in Chrome Web Store Developer Dashboard
4. Submit for review

## License

MIT
