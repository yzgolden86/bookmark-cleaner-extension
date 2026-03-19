# Bookmark Cleaner

[中文说明](README.zh-CN.md)

Bookmark Cleaner is a Chrome extension that scans your bookmarks, detects broken links and duplicate URLs, and helps you keep everything clean with clear visual status labels.

## Features

- Scan all bookmarks and label each item as valid, broken, or suspicious
- Detect duplicate URLs in the same folder or across folders
- Auto-clean duplicates inside the same folder (optional)
- Manual “Mark as Valid” whitelist to override false negatives
- Retry failed links with exponential backoff
- Tree view with multi-level folder structure and collapsible nodes
- Grouped results by folder + status
- Export reports to CSV or JSON

## Screenshots

Add your screenshots in `screenshots/` and link them here. Example:

![Dashboard](screenshots/dashboard.svg)
![Whitelist](screenshots/whitelist.svg)

## Screens

- New tab dashboard with full bookmark list and real-time status
- Color-coded badges and cards for quick inspection

## Installation (Local)

1. Open Chrome and navigate to `chrome://extensions`
2. Enable **Developer mode**
3. Click **Load unpacked**
4. Select the folder:
   `bookmark-cleaner-extension`

## Usage

1. Click the extension icon to open the dashboard
2. Click **Start Scan**
3. Use filters to view broken / suspicious / duplicate links
4. Use **Retry Failed** for second-pass verification
5. Click **Mark as Valid** to whitelist any false negatives
6. Export results to CSV or JSON if needed

## Accuracy Notes

Some sites block HEAD requests or respond with opaque CORS results. Bookmark Cleaner uses:

- HEAD + GET dual checks
- Retry on suspicious/broken links with exponential backoff
- Manual whitelist override

This approach minimizes false negatives while keeping scan performance reasonable.

## Project Structure

```
bookmark-cleaner-extension/
  background.js
  manifest.json
  icons/
  dashboard/
    index.html
    styles.css
    app.js
```

## Permissions

- `bookmarks` to read and remove bookmarks
- `storage` to persist preferences and whitelist
- `tabs` to open the dashboard and open bookmark links
- `host_permissions` `<all_urls>` for link checking

## License

MIT
