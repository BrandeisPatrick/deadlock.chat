/**
 * Hero Stats UI Component
 * Pure UI rendering - no API calls, only accepts data and returns HTML
 */

class HeroStatsUI {
    constructor() {
        this.currentView = 'cards';
        this.currentSort = 'winrate';
    }

    render(heroes, options = {}) {
        const { view = this.currentView, sort = this.currentSort } = options;
        const sortedHeroes = this.sortHeroes(heroes, sort);
        return view === 'cards' ? this.renderCardView(sortedHeroes) : this.renderTableView(sortedHeroes);
    }

    renderLoading() {
        return `<div class="ui-state-container"><div class="spinner"></div><p class="ui-state-text">Loading all heroes and analytics data...</p></div>`;
    }

    renderError(error) {
        return `<div class="ui-state-container"><div class="ui-state-icon">&#10060;</div><h3 class="ui-state-title">Failed to Load Heroes</h3><p class="ui-state-message">${error.message}</p><button onclick="window.retryHeroStats()" class="btn">Retry</button></div>`;
    }

    renderEmpty() {
        return `<div class="ui-state-container"><div class="ui-state-icon">&#129464;</div><h3 class="ui-state-title">No Hero Data Available</h3><p class="ui-state-message">Hero statistics will appear here once data is loaded.</p></div>`;
    }

    getDisplayName(name) {
        return window.abbreviateName ? window.abbreviateName(name) : (name || 'Unknown');
    }

    sortHeroes(heroes, sortBy) {
        const heroArray = [...heroes];
        switch (sortBy) {
            case 'winrate': return heroArray.sort((a, b) => b.winRate - a.winRate);
            case 'pickrate': return heroArray.sort((a, b) => b.pickRate - a.pickRate);
            case 'matches': return heroArray.sort((a, b) => b.matches - a.matches);
            case 'name': return heroArray.sort((a, b) => a.name.localeCompare(b.name));
            case 'tier':
                const tierOrder = { 'S': 0, 'A': 1, 'B': 2, 'C': 3, 'D': 4, 'N/A': 5 };
                return heroArray.sort((a, b) => {
                    const tierDiff = tierOrder[a.tier] - tierOrder[b.tier];
                    return tierDiff !== 0 ? tierDiff : b.winRate - a.winRate;
                });
            default: return heroArray.sort((a, b) => b.winRate - a.winRate);
        }
    }

    renderCardView(heroes) {
        return `<div class="ui-card-grid grid-auto">${heroes.map(hero => this.renderHeroCard(hero)).join('')}</div>`;
    }

    renderHeroCard(hero) {
        const tierColor = this.getTierColor(hero.tier);
        const imageUrl = this.getHeroImageUrl(hero);
        const isLeaked = hero.matches === 0;

        return `
            <div class="hero-card card card-hover" ${isLeaked ? 'style="opacity: 0.6; filter: grayscale(50%);"' : ''}>
                <div class="tier-badge ui-badge" style="border-color: ${tierColor};">${isLeaked ? 'LEAKED' : hero.tier}</div>
                ${isLeaked ? '<div class="leaked-badge t-sm">&#128274; UNRELEASED</div>' : ''}
                <div class="hero-img" style="background: linear-gradient(to bottom, transparent, rgba(0,0,0,0.8)), url('${imageUrl}') center/cover;">
                    <div class="hero-name-overlay t-md truncate" title="${hero.name}">${this.getDisplayName(hero.name)}</div>
                </div>
                <div class="card-stats">
                    <div class="flex-between"><span class="t-sm">Win Rate</span><span class="t-bold" style="color: ${this.getWinRateColor(hero.winRate)};">${hero.winRate.toFixed(1)}%</span></div>
                    <div class="flex-between"><span class="t-sm">Pick Rate</span><span class="t-md">${hero.pickRate.toFixed(1)}%</span></div>
                    <div class="flex-between"><span class="t-sm">Matches</span><span class="t-md t-bold">${this.formatNumber(hero.matches)}</span></div>
                    <div class="flex-between"><span class="t-sm">KDA</span><span class="t-md t-bold">${hero.kda.ratio.toFixed(2)}</span></div>
                </div>
            </div>
        `;
    }

    renderTableView(heroes) {
        const rows = heroes.map((hero, index) => this.renderHeroRow(hero, index + 1)).join('');
        return `
            <div class="ui-table-wrapper">
                <table class="ui-data-table">
                    <thead>
                        <tr>
                            <th class="ui-th">#</th>
                            <th class="ui-th">Hero</th>
                            <th class="ui-th text-center">Tier</th>
                            <th class="ui-th text-right">Win%</th>
                            <th class="ui-th text-right hide-mobile">Pick%</th>
                            <th class="ui-th text-right hide-mobile">Matches</th>
                            <th class="ui-th text-center">K/D/A</th>
                            <th class="ui-th text-right">KDA</th>
                        </tr>
                    </thead>
                    <tbody>${rows}</tbody>
                </table>
            </div>
        `;
    }

    renderHeroRow(hero, rank) {
        const tierColor = this.getTierColor(hero.tier);
        const imageUrl = this.getHeroImageUrl(hero);
        const displayName = this.getDisplayName(hero.name);

        return `
            <tr class="ui-tr">
                <td class="ui-td muted t-bold">${rank}</td>
                <td class="ui-td">
                    <div class="flex-gap">
                        <img src="${imageUrl}" alt="${hero.name}" class="item-img-sm">
                        <span class="t-md t-bold truncate" title="${hero.name}">${displayName}</span>
                    </div>
                </td>
                <td class="ui-td text-center"><span class="ui-badge" style="border-color: ${tierColor};">${hero.tier}</span></td>
                <td class="ui-td text-right t-bold" style="color: ${this.getWinRateColor(hero.winRate)};">${hero.winRate.toFixed(1)}%</td>
                <td class="ui-td text-right hide-mobile t-bold">${hero.pickRate.toFixed(1)}%</td>
                <td class="ui-td text-right hide-mobile t-bold">${this.formatNumber(hero.matches)}</td>
                <td class="ui-td text-center t-mono">${hero.kda.kills}/${hero.kda.deaths}/${hero.kda.assists}</td>
                <td class="ui-td text-right t-bold">${hero.kda.ratio.toFixed(2)}</td>
            </tr>
        `;
    }

    getHeroImageUrl(hero) {
        if (hero.images?.selection_image) return hero.images.selection_image;
        if (hero.images?.icon_image_small) return hero.images.icon_image_small;
        if (hero.id && window.getHeroImageUrl) {
            const mappedUrl = window.getHeroImageUrl(hero.id);
            if (mappedUrl) return mappedUrl;
        }
        const heroSlug = hero.className?.replace('hero_', '') || hero.name.toLowerCase();
        return `https://assets-bucket.deadlock-api.com/assets-api-res/images/heroes/${heroSlug}_mm.webp`;
    }

    getTierColor(tier) {
        const colors = { 'S': 'var(--accent)', 'A': '#00ff41', 'B': '#ffa500', 'C': '#ffff00', 'D': '#a0a0a0', 'N/A': 'var(--text-secondary)' };
        return colors[tier] || colors['N/A'];
    }

    getWinRateColor(winRate) {
        if (winRate >= 55) return 'var(--success)';
        if (winRate >= 52) return '#00ff41';
        if (winRate >= 48) return '#ffa500';
        if (winRate >= 45) return '#ff8041';
        return 'var(--error)';
    }

    formatNumber(num) {
        if (num >= 1000000) return (num / 1000000).toFixed(1) + 'M';
        if (num >= 1000) return (num / 1000).toFixed(1) + 'K';
        return num.toString();
    }

    setView(view) { this.currentView = view; }
    setSort(sort) { this.currentSort = sort; }
}

const heroStatsUI = new HeroStatsUI();
export default heroStatsUI;
