# Deadlock Stats

**Player search, match breakdowns, hero matchups and AI match reviews for Deadlock.**

Live site: [batlock.vercel.app](https://batlock.vercel.app)

## Features

- **Player search** by Steam name, with live suggestions. Also takes Steam profile links, SteamID64, SteamID3 and match IDs.
- **Player profiles**: rank, form, heroes, teammates, opponents and full match history.
- **Match breakdowns**: scoreboard, lanes, soul lead, objectives, items, who killed whom, and how even the match looked beforehand. Everything exports as JSON.
- **AI match review** with your own API key (Anthropic, OpenAI, Google Gemini or OpenRouter), or with one the site provides.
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
npm run dev        # http://localhost:5173, with the same headers and functions as production
```

| Command | What it does |
|---|---|
| `npm run dev` | Local server for `public/` and `api/`, using the headers in `vercel.json` |
| `npm test` | Unit tests |
| `npm run gather` | Refreshes the hero, ability, item and rank snapshots in `public/data/` |
| `npm run build` | Runs `gather` and gives the service worker a new version, so that offline copies update; Vercel does this on every deploy. If the API is down, the committed snapshot is used |

### Environment variables

All are optional. Set them in Vercel under Settings, Environment Variables.

Site-funded reviews are off by default. First set and verify a monthly spend limit on a dedicated workspace in [Claude Console](https://platform.claude.com/spending/spend-limits). Then add that workspace's key and enable reviews in Vercel's Production environment. Redeploy and check `/api/analyze?status=1`. The switch and the per-instance rate limits do not enforce a monthly budget. Personal keys work independently.

| Variable | Purpose |
|---|---|
| `ANTHROPIC_API_KEY` | Server-only key from the capped Claude workspace |
| `SITE_AI_ENABLED` | Set to `true` to allow the site to pay for reviews using that key. Leave unset to disable spending. |
| `ANTHROPIC_MODEL` | Claude model for those reviews (default `claude-opus-5-6`) |
| `STEAM_API_KEY` | Steam profile lookups through `/api/steam-user?steamids=`. Custom Steam URLs resolve without it |

### How AI keys are handled

A visitor's own key is kept in their browser and sent only to the provider they chose, never to this site's server. By default it is forgotten when the tab closes. The Content-Security-Policy in `vercel.json` limits which hosts the page can contact, and all text from Steam and from AI models is escaped before it is shown.

## How it fits together

```
api/                      Vercel functions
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
scripts/                  Dev server, data gathering and version stamp
tests/unit/               node --test
tests/browser/            Browser checks (unfinished, see its README)
```

Current status and next steps are in [HANDOFF.md](HANDOFF.md).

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

The project's original code is available under the [MIT License](LICENSE). Third-party artwork, game data and dependencies retain their respective rights.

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
