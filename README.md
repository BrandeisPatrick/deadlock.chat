# 🎯 Deadlock.chat

**A comprehensive web app for analyzing Deadlock match data, hero statistics, and player performance.**

🌐 **Live Site**: [https://www.deadlock.chat](https://www.deadlock.chat)

## ✨ Features

- **👤 Player Search**: Find anyone by **Steam name** (live suggestions as you type), Steam profile link (`/profiles/…` or `/id/…`), SteamID64 or account ID. Profile, rank, win rate, KDA, most-played heroes and full match history with ranked/unranked filters.
- **🔍 Match Analysis**: Both teams with names, ranks, K/D/A, souls and damage, plus an on-demand team-balance check.
- **🦸 Hero Stats**: Win rate, pick rate and real KDA for every hero, filterable by period and rank.
- **📊 Item Stats**: Win rate, pick rate and average buy time for every shop item, overall or per hero.
- **⭐ Saved & recent players**: One tap to get back to the profiles you check most.
- **📱 Mobile first**: Bottom tab bar, large tap targets, safe-area aware, no zoom lock; shareable links for every player and match.
- **⚡ Reliable**: Timeouts, automatic retries, cached game data, and clear error messages with a retry button.

## 🚀 Getting Started

### Prerequisites

- Node.js 18+ (no npm dependencies)

### Run locally

```bash
git clone https://github.com/BrandeisPatrick/deadlock-chat.git
cd deadlock-chat
npm run dev        # http://localhost:3000
```

`npm run dev` serves `public/`, runs the functions in `api/`, and proxies other `/api/*` calls to the Deadlock API, just like `vercel.json` does in production. `vercel dev` also works.

### Environment Variables (optional)

```env
STEAM_API_KEY=your_steam_api_key_here
```

Not required. Player search, profiles and avatars come from the Deadlock API, and `steamcommunity.com/id/<name>` links fall back to Steam's public profile data when no key is set.

## 🛠️ Tech Stack

- **Frontend**: Vanilla JavaScript (ES modules), HTML, hand-written mobile-first CSS. No build step.
- **API**: Vercel serverless functions for Steam lookups
- **Data Sources**:
  - [Deadlock API](https://api.deadlock-api.com) for players, matches, hero/item analytics and game assets
  - [Steam](https://steamcommunity.com/dev) for custom profile URL lookups
- **Hosting**: Vercel

## 📁 Project Structure

```
├── api/                    # Serverless functions
│   ├── deadlock-proxy.mjs  # Deadlock API proxy (api.deadlock-api.com only)
│   ├── steam-api.mjs       # Steam helpers
│   └── steam-user.mjs      # Custom URL → SteamID lookup
├── public/
│   ├── index.html          # App shell
│   ├── js/
│   │   ├── main.js         # Hash router
│   │   ├── api.js          # Fetch layer (timeouts, retries, caching)
│   │   ├── assets.js       # Heroes, items, ranks
│   │   ├── players.js      # Player search & profiles
│   │   └── views/          # Home, player, match, heroes, items
│   └── styles/app.css      # Mobile-first styles
├── scripts/dev-server.mjs  # Local dev server
└── vercel.json             # Deployment configuration
```

## 🤝 Contributing

We welcome contributions from the community! Here's how you can help:

### 🐛 Found a Bug?
- Check if it\'s already reported in [Issues](https://github.com/BrandeisPatrick/deadlock-chat/issues)
- Create a new issue with detailed reproduction steps

### 💡 Feature Ideas?
- Open a [Feature Request](https://github.com/BrandeisPatrick/deadlock-chat/issues/new)
- Describe the feature and its benefits to users

### 🔧 Want to Code?

1. **Fork the repository**
2. **Create a feature branch**: `git checkout -b feature/amazing-feature`
3. **Make your changes** following the existing code style
4. **Test thoroughly** - ensure the app works on mobile and desktop
5. **Commit your changes**: `git commit -m 'Add amazing feature'`
6. **Push to your branch**: `git push origin feature/amazing-feature`
7. **Open a Pull Request**

### 🎯 Areas We Need Help With

- [ ] **Enhanced Match Details**: Expand match search results to include more comprehensive information.
- [ ] **Player Performance Comparison**: Implement functionality to compare individual player performance against average database statistics.
- [ ] **Lane Analysis**: Integrate lane-specific data, including lane combo strength, win/loss status, denies, and last hits.


## 📊 Development Commands

```bash
npm run dev                # Local dev server on http://localhost:3000

vercel                     # Deploy preview
vercel --prod              # Deploy to production
```

## 🔧 API Documentation

### Deadlock API
- **Base URL**: `https://api.deadlock-api.com/v1/` (game assets under `/v1/assets/`)
- Requests are retried automatically on rate limits and server errors.

### Key Endpoints Used
- `/players/steam-search` - Search players by Steam name
- `/players/steam`, `/players/rank` - Batch profiles and ranks
- `/players/{id}/match-history` - Player match history
- `/matches/{id}/metadata` - Match details
- `/analytics/hero-stats`, `/analytics/item-stats` - Hero and item statistics

## 🚦 Roadmap

- [ ] **User Authentication**: Implement secure user login and registration.
- [ ] **Database Integration**: Connect to a database for storing hero and item statistics.
- [ ] **AI Chat Guidance**: Develop an AI-powered chat for in-match item recommendations and strategic advice.


## 📄 License

This project is open source and available under the [MIT License](LICENSE).

## 🙏 Acknowledgments

- **Deadlock Community** for game data and feedback
- **Deadlock API Team** for providing comprehensive game statistics
- **Contributors** who help improve the platform
- **Valve** for creating Deadlock

## 📞 Support

- **🐛 Bug Reports**: [GitHub Issues](https://github.com/BrandeisPatrick/deadlock-chat/issues)
- **💬 Discussions**: [GitHub Discussions](https://github.com/BrandeisPatrick/deadlock-chat/discussions)
- **📧 Contact**: Open an issue for direct contact

---

**⭐ Star this repo if you find it helpful!**

Made with ❤️ for the Deadlock community