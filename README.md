# Deadlock Stats

**Player search, match breakdowns, hero matchups and AI match reviews for Deadlock.**

The release target is a static GitHub Pages project at `/deadlock.chat/`. Only the contents of `_site/` belong on the public host.

## Features

- **Player search** by Steam name, with live suggestions. Also takes numeric profile links, SteamID64, SteamID3 and match IDs. For custom Steam links such as `/id/name`, search by display name instead.
- **Player profiles**: rank, form, heroes, teammates, opponents and full match history.
- **Match breakdowns**: scoreboard, lanes, soul lead, objectives, items, who killed whom, and how even the match looked beforehand. Everything exports as JSON.
- **AI match review** with your own API key (Anthropic, OpenAI, Google Gemini or OpenRouter), kept in page memory until reload or tab close.
- **Matchups**: which opponents and partners go better or worse than expected, head-to-head numbers and items that do better against a given hero.
- **Draft tool**: win estimate for 6v6 drafts and suggestions for the next pick.
- **Hero and item statistics** by rank and time window.
- **Sync**: saved players refresh in the background, open pages stay available offline, and a link moves your players to another device.

## Getting started

Needs Node.js 22 or newer. There is nothing to compile: the browser runs the files in `public/` as they are.

```bash
git clone https://github.com/BrandeisPatrick/deadlock.chat.git
cd deadlock.chat
npm install
npm run dev        # edit and test the source at http://localhost:5173/
```

| Command | What it does |
|---|---|
| `npm run dev` | Serve the source files at the root. Includes the old API handlers for local regression tests |
| `npm test` | Run unit tests |
| `npm run gather` | Refresh the checked-in snapshots in `public/data/` |
| `npm run build` | Recreate `_site/`, refresh the four snapshots there, stamp the service worker and check the output. If the API is down, use the checked-in data |
| `npm run preview:pages` | Serve only `_site/` at [the project path](http://localhost:4173/deadlock.chat/) without backend routes or hosting headers |

### GitHub Pages

Build with Node.js 22 or newer. The static build requires no package installation or credentials. Run the [browser checks](tests/browser/README.md) against the preview before publication. Publish only the contents of `_site/`. The repository contains historical files, tests and server functions that are intentionally absent from this directory. A Pages deployment can expose all uploaded files even if the repository is private.

The static app calls the community Deadlock API from the browser. No site key or Steam Web API key is used. Keep this repository private. [GitHub Pages on a private repository](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages) requires an eligible plan and Pages settings access. Automatic Vercel deployments from Git are disabled in `vercel.json`. This setting does not pause a site that is already live.

Players and offline data are stored per browser origin. A new hostname starts with separate storage. To move a saved player list, use the share link from the original app if available. The old Vercel version predates that share feature, so those players may need to be added again.

### Personal keys

AI reviews are optional. The visitor pays their chosen provider. The app sends the key in a request header directly to that provider, refuses redirects, and keeps the key in page memory. Reloading or closing the tab clears it. Completed reviews and follow-up answers remain available in IndexedDB. A new request requires a key again.

A browser page cannot protect a key from a compromised script or a browser extension with page access. Use a restricted, low-limit key if you accept that risk. A dedicated hostname gives the app its own origin. GitHub project paths on the same hostname share browser storage. The page includes a Content Security Policy because GitHub Pages does not use Vercel's headers. The key form is disabled inside frames.

Never put a credential in the repository, a generated file, build variables or a URL. The output check catches common credential patterns and unexpected files.

Before publishing, build a clean checkout without AI or Steam credentials. Scan both the source tree and the final `_site/` contents for secrets and resolve each finding. Run the static browser checks against those exact files, then publish only the verified directory. Any rebuild needs its own check because it can fetch newer game data.

## How it fits together

```
api/                      Legacy server code, excluded from GitHub Pages
  analyze.mjs             AI review with the site's own key
  steam-user.mjs          Steam custom URL lookup
  deadlock-proxy.mjs      Proxy limited to the Deadlock API
public/
  index.html, sw.js       Shell and service worker
  data/                   Hero, ability, item and rank snapshots (generated)
  js/app.js               Entry
  js/core/                Router, UI kit, sync, API access, saved players
  js/lib/                 Pure logic shared by browser, server and tests
  js/ai/                  AI providers, prompt and review panel
  js/views/               One module per screen, loaded on demand
  styles/                 base.css and one file per view
scripts/                  Local servers, static export, snapshot gathering and checks
tests/unit/               node --test
tests/browser/            Cross-browser checks, including the static build
```

The [original handoff](HANDOFF.md) describes the earlier Vercel project and historical decisions.

Data comes from the community-run [Deadlock API](https://api.deadlock-api.com/docs). This project is not affiliated with Valve.

## 🤝 Contributing

We welcome contributions from the community! Here's how you can help:

### 🐛 Found a Bug?
- Check if it's already reported in [Issues](https://github.com/BrandeisPatrick/deadlock.chat/issues)
- Create a new issue with detailed reproduction steps

### 💡 Feature Ideas?
- Open a [Feature Request](https://github.com/BrandeisPatrick/deadlock.chat/issues/new)
- Describe the feature and its benefits to users

### 🔧 Want to Code?

1. **Fork the repository**
2. **Create a feature branch**: `git checkout -b feature/amazing-feature`
3. **Make your changes** following the existing code style
4. **Test thoroughly**: run `npm test` and check the app at phone and desktop widths
5. **Commit your changes**: `git commit -m 'Add amazing feature'`
6. **Push to your branch**: `git push origin feature/amazing-feature`
7. **Open a Pull Request**

## Roadmap

- [ ] **User Authentication**: Implement secure user login and registration.
- [ ] **Database Integration**: Connect to a database for storing hero and item statistics.
- [ ] **AI Chat Guidance**: In-match item recommendations and strategic advice. Reviews of finished matches are done.

## 📄 License

The project's original code is available under the [MIT License](LICENSE). The [font notices](public/fonts/OFL.txt) cover Inter and Space Mono. The export includes both licenses. Third-party artwork, game data and dependencies retain their respective rights.

## 🙏 Acknowledgments

- **Deadlock Community** for game data and feedback
- **Deadlock API Team** for providing comprehensive game statistics
- **Contributors** who help improve the platform
- **Valve** for creating Deadlock

## 📞 Support

- **🐛 Bug Reports**: [GitHub Issues](https://github.com/BrandeisPatrick/deadlock.chat/issues)
- **💬 Discussions**: [GitHub Discussions](https://github.com/BrandeisPatrick/deadlock.chat/discussions)
- **📧 Contact**: Open an issue for direct contact

---

**⭐ Star this repo if you find it helpful!**

Made with ❤️ for the Deadlock community
