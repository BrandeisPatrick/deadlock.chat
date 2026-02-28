// Simple Item Statistics Module - Table View

// Global mapping storage for debugging
window.itemImageMappings = [];

// Helper function to show specific item mapping
window.showItemMapping = function(itemName) {
    const mapping = window.itemImageMappings.find(m => 
        m.name.toLowerCase().includes(itemName.toLowerCase())
    );
    if (mapping) {
        console.table([mapping]);
        return mapping;
    } else {
        return null;
    }
};

// Helper to show all category mismatches
window.showCategoryMismatches = function() {
    const mismatches = window.itemImageMappings.filter(m => 
        m.apiCategory !== 'none' && m.apiCategory !== 'unknown' && 
        m.apiCategory !== m.detectedCategory && 
        !m.apiCategory.includes(m.detectedCategory)
    );
    console.table(mismatches);
    return mismatches;
};

// Mobile detection helper
function isMobileDevice() {
    return window.innerWidth <= 768 || 
           ('ontouchstart' in window) || 
           (navigator.maxTouchPoints > 0);
}

export async function initializeItemStats() {
    
    // Clear previous mappings
    window.itemImageMappings = [];
    
    // Show loading state
    const container = document.getElementById('item-stats-container');
    if (!container) {
        console.error('❌ [Item Stats] Container not found');
        return;
    }
    
    container.innerHTML = `
        <div class="ui-state-container">
            <div class="spinner"></div>
            <p class="ui-state-text">Loading item statistics...</p>
        </div>
    `;
    
    try {
        // Fetch items data
        const itemsResponse = await fetch('https://assets.deadlock-api.com/v2/items');
        const itemsData = await itemsResponse.json();
        
        // Fetch heroes data for filtering
        const heroesResponse = await fetch('https://assets.deadlock-api.com/v2/heroes');
        const heroesData = await heroesResponse.json();
        
        // Fetch item statistics (initially without hero filter)
        const statsData = await fetchItemStatistics();
        
        // Process and display items with enhanced statistics
        displaySimpleItemTable(container, itemsData, statsData.buildStats, statsData.itemStats, statsData.totalBuilds, heroesData);
        
    } catch (error) {
        console.error('❌ [Item Stats] Error loading items:', error);
        container.innerHTML = `
            <div class="ui-state-container">
                <div class="ui-state-icon">&#10060;</div>
                <h3 class="ui-state-title">Failed to Load Items</h3>
                <p class="ui-state-message">Unable to fetch item statistics.</p>
                <button onclick="window.loadItemStats()" class="btn">Retry</button>
            </div>
        `;
    }
}

// Helper function to fetch item statistics with optional hero filtering
async function fetchItemStatistics(heroId = null) {
    const results = { buildStats: null, itemStats: null, totalBuilds: 0 };
    
    // Build hero query parameter
    const heroParam = heroId && heroId !== 'all' ? `?hero_id=${heroId}` : '';
    
    // Fetch build statistics for usage data
    try {
        
        let buildResponse;
        try {
            buildResponse = await fetch(`https://api.deadlock-api.com/v1/analytics/build-item-stats${heroParam}`);
        } catch (corsError) {
            buildResponse = await fetch('/api/deadlock-proxy?url=' + encodeURIComponent(`https://api.deadlock-api.com/v1/analytics/build-item-stats${heroParam}`));
        }
        
        if (buildResponse.ok) {
            results.buildStats = await buildResponse.json();
            
            // Calculate total builds for usage percentage
            results.totalBuilds = results.buildStats.reduce((sum, stat) => sum + (stat.builds || 0), 0);
        } else {
        }
    } catch (error) {
    }
    
    // Fetch item statistics for win/loss data
    try {
        
        let itemStatsResponse;
        try {
            itemStatsResponse = await fetch(`https://api.deadlock-api.com/v1/analytics/item-stats${heroParam}`);
        } catch (corsError) {
            itemStatsResponse = await fetch('/api/deadlock-proxy?url=' + encodeURIComponent(`https://api.deadlock-api.com/v1/analytics/item-stats${heroParam}`));
        }
        
        if (itemStatsResponse.ok) {
            results.itemStats = await itemStatsResponse.json();
        } else {
        }
    } catch (error) {
    }
    
    return results;
}

// Manual name mappings for items with different image names
const IMAGE_NAME_EXCEPTIONS = {
    'Extended Magazine': 'basic_magazine',
    'Compress Cooldown': 'improved_cooldown',
    'Spellslinger': 'spell_slinger'
    // 'Bullet Armor' mapping to be added when found
};

// Helper function to convert item name to snake_case
function toSnakeCase(str) {
    return str
        .toLowerCase()
        .replace(/'/g, '') // Remove apostrophes completely
        .replace(/[^a-z0-9]+/g, '_') // Replace other non-alphanumeric with underscores
        .replace(/^_+|_+$/g, ''); // Remove leading/trailing underscores
}

// Get the correct image name for an item, checking exceptions first
function getItemImageName(itemName) {
    // Check for manual exceptions first
    if (IMAGE_NAME_EXCEPTIONS[itemName]) {
        return IMAGE_NAME_EXCEPTIONS[itemName];
    }
    // Otherwise use normal snake_case conversion
    return toSnakeCase(itemName);
}

// Proper game category mappings based on actual item locations
// These are confirmed by testing the actual image URLs
const ITEM_CATEGORIES = {
    // WEAPON ITEMS (damage, fire rate, ammo, bullets)
    'monster rounds': 'weapon',
    'hollow point': 'weapon',
    'slowing bullets': 'weapon',
    'tesla bullets': 'weapon',
    'spirit shredder bullets': 'weapon',
    'mystic shot': 'weapon',
    'spirit rend': 'weapon',
    'sekhmet\'s spirit': 'weapon',
    'headshot booster': 'weapon',
    'point blank': 'weapon',
    'close quarters': 'weapon',
    'long range': 'weapon',
    'pristine emblem': 'weapon',
    'basic magazine': 'weapon',
    'burst fire': 'weapon',
    'kinetic dash': 'weapon',
    'shadow weave': 'weapon',
    'slowing hex': 'spirit',
    'silencer': 'weapon',
    'active reload': 'weapon',
    'backstabber': 'weapon',
    'blood tribute': 'weapon',
    'express shot': 'weapon',
    'spellslinger': 'weapon',
    'cultist sacrifice': 'weapon',
    
    // VITALITY ITEMS (health, armor, healing, survivability)
    'phantom strike': 'vitality',
    'vampiric burst': 'vitality',
    'enchanter\'s emblem': 'vitality',  // Exception: mods_tech but vitality in game
    'spirit resilience': 'vitality',
    'extra health': 'vitality',
    'toughness': 'vitality',
    'bullet armor': 'vitality',
    'spirit armor': 'vitality',
    'healing rite': 'vitality',
    'health nova': 'vitality',
    'lifestrike': 'vitality',
    'leech': 'vitality',
    'fortitude': 'vitality',
    'divine barrier': 'vitality',
    'enduring spirit': 'vitality',
    'restoration shot': 'vitality',
    'return fire': 'vitality',
    'reactive barrier': 'vitality',
    'debuff remover': 'vitality',
    'rescue beam': 'vitality',
    'metal skin': 'vitality',
    'colossus': 'vitality',
    'spellbreaker': 'vitality',  // Anti-magic vitality item
    'juggernaut': 'vitality',    // Tank vitality item
    'counterspell': 'vitality',  // Another anti-magic vitality item
    'healbane': 'vitality',       // Healing reduction item (API says vitality despite mods_tech path)
    
    // SPIRIT ITEMS (ability power, cooldowns, spirit)
    'mystic burst': 'spirit',
    'improved cooldown': 'spirit',
    'superior cooldown': 'spirit',
    'transcendent cooldown': 'spirit',
    'boundless spirit': 'spirit',
    'echo shard': 'spirit',
    'refresher': 'spirit',
    'improved spirit': 'spirit',
    'superior spirit': 'spirit',
    'ethereal shift': 'spirit',
    'mystic reach': 'spirit',
    'quicksilver reload': 'spirit',
    'surge of power': 'spirit',
    'diviner\'s kevlar': 'spirit',
    'torment pulse': 'spirit',
    'knockdown': 'spirit',
    'compress cooldown': 'spirit',
    'mercurial magnum': 'spirit',  // Spirit item (API says spirit despite mods_weapon path)
};

// Items that don't exist in /items/ endpoint - fallback to API images only
const ITEMS_WITHOUT_OPTIMIZED_IMAGES = new Set([
    'bullet armor',  // Still needs mapping
    'weapon_upgrade_t1',
    'weapon_upgrade_t2', 
    'weapon_upgrade_t3',
    'weapon_upgrade_t4',
    'weapon_upgrade_t5',
    'upgrade_clip_size_fixed_t3',
    'upgrade_clip_size_2',
    'upgrade_clip_size_3',
    'transcendence'  // Different from 'transcendent cooldown'
]);

// Helper function to determine item category
function determineItemCategory(item) {
    const nameLower = item.name.toLowerCase();
    
    // First check our known mappings
    if (ITEM_CATEGORIES[nameLower]) {
        return ITEM_CATEGORIES[nameLower];
    }
    
    // For items not in our mapping, try to determine from the API image path
    // This is not 100% reliable but gives us a starting point
    if (item.image) {
        // The API paths don't directly map to game categories
        // mods_weapon -> usually weapon items
        // mods_armor -> usually vitality items  
        // mods_tech -> usually spirit items
        // mods_utility -> mixed, often weapon
        
        if (item.image.includes('/mods_weapon/')) {
            // Most weapon mods are weapon category
            return 'weapon';
        }
        if (item.image.includes('/mods_armor/')) {
            // Armor mods are vitality
            return 'vitality';
        }
        if (item.image.includes('/mods_tech/')) {
            // Tech mods are usually spirit, but check for exceptions
            if (nameLower.includes('armor') || nameLower.includes('health') || 
                nameLower.includes('resilience') || nameLower.includes('emblem')) {
                // These are likely vitality despite being in tech
                return 'vitality';
            }
            return 'spirit';
        }
        if (item.image.includes('/mods_utility/')) {
            // Utility is mixed - try to guess based on name
            if (nameLower.includes('health') || nameLower.includes('armor')) {
                return 'vitality';
            }
            if (nameLower.includes('cooldown') || nameLower.includes('spirit')) {
                return 'spirit';
            }
            return 'weapon'; // Default utility to weapon
        }
    }
    
    // Last resort: guess based on name patterns
    if (nameLower.includes('bullet') || nameLower.includes('shot') || 
        nameLower.includes('rounds') || nameLower.includes('ammo')) {
        return 'weapon';
    }
    if (nameLower.includes('health') || nameLower.includes('armor') || 
        nameLower.includes('healing') || nameLower.includes('vitality')) {
        return 'vitality';
    }
    if (nameLower.includes('cooldown') || nameLower.includes('spirit') || 
        nameLower.includes('ability')) {
        return 'spirit';
    }
    
    // Default to weapon if we can't determine
    return 'weapon';
}

// Helper function to generate the new image URL format
function generateItemImageUrl(item) {
    // Generate the correct image name (with exceptions handled)
    const snakeName = getItemImageName(item.name);
    const nameLower = item.name.toLowerCase();
    
    // Check if this item doesn't have optimized images - fallback only
    if (ITEMS_WITHOUT_OPTIMIZED_IMAGES.has(nameLower)) {
        const mapping = {
            name: item.name,
            snakeName: snakeName,
            apiImage: item.image || 'NO API IMAGE',
            detectedCategory: 'FALLBACK_ONLY',
            generatedUrl: 'SKIPPED - No optimized image available',
            apiCategory: item.image ? (item.image.match(/\/mods_(\w+)\//)?.[1] || 'unknown') : 'none',
            status: 'fallback_only'
        };
        window.itemImageMappings.push(mapping);
        
        return {
            primary: item.image || null,
            fallback: item.image || null
        };
    }
    
    // Use the API's item_slot_type if available, otherwise determine category
    const category = item.item_slot_type || determineItemCategory(item);
    
    // Build the new URL
    const newUrl = `https://assets-bucket.deadlock-api.com/assets-api-res/images/items/${category}/${snakeName}_sm.png`;
    
    // Store mapping for debugging
    const mapping = {
        name: item.name,
        snakeName: snakeName,
        apiImage: item.image || 'NO API IMAGE',
        detectedCategory: category,
        generatedUrl: newUrl,
        apiCategory: item.image ? (item.image.match(/\/mods_(\w+)\//)?.[1] || 'unknown') : 'none',
        status: 'optimized'
    };
    
    // Add to global mappings
    window.itemImageMappings.push(mapping);
    
    // Return URLs with fallback
    return {
        primary: newUrl,
        fallback: item.image || null
    };
}

function displaySimpleItemTable(container, itemsData, buildStats, itemStats, totalBuilds, heroesData) {
    // Store state for filters and sorting
    if (!window.itemStatsState) {
        window.itemStatsState = {
            categoryFilter: 'all',
            tierFilter: 'all',
            sortBy: 'usage',
            sortOrder: 'desc',
            heroFilter: 'all',
            view: 'table'
        };
    }
    
    // Create build stats lookup for usage data
    const buildStatsMap = new Map();
    if (buildStats) {
        buildStats.forEach(stat => {
            buildStatsMap.set(stat.item_id, stat);
        });
    }
    
    // Create item stats lookup for win rate data
    const itemStatsMap = new Map();
    if (itemStats) {
        itemStats.forEach(stat => {
            // Calculate win rate from wins and matches
            const winRate = stat.matches > 0 ? (stat.wins / stat.matches * 100) : 0;
            itemStatsMap.set(stat.item_id, {
                ...stat,
                winRate: winRate
            });
        });
    }
    
    
    // Filter for purchasable upgrade items - items with a cost value
    const items = itemsData
        .filter(item => {
            // Only include items that have a cost (purchasable items)
            // and are not test/debug items
            return item.name && 
                   item.cost !== undefined && 
                   item.cost !== null &&
                   parseInt(item.cost) > 0 &&
                   !item.class_name?.includes('test') &&
                   !item.class_name?.includes('debug') &&
                   !item.name.includes('Melee') &&
                   !item.class_name?.includes('weapon_set') &&
                   !item.class_name?.includes('ability_');
        })
        .map(item => {
            const buildData = buildStatsMap.get(item.id);
            const itemStatData = itemStatsMap.get(item.id);
            
            // Cost is at the root level of the item
            const cost = parseInt(item.cost) || 0;
            
            // Use actual tier and category from API
            const tier = item.item_tier || 1;
            const category = item.item_slot_type || 'unknown';
            
            // Calculate usage percentage from build data
            const usageCount = buildData ? buildData.builds : 0;
            const usagePercent = totalBuilds > 0 ? (usageCount / totalBuilds * 100) : 0;
            
            // Get win rate from item stats
            const winRate = itemStatData ? itemStatData.winRate : 0;
            const matches = itemStatData ? itemStatData.matches : 0;
            
            // Generate optimized image URLs
            const imageUrls = generateItemImageUrl(item);
            
            return {
                id: item.id,
                name: item.name,
                tier: tier,
                cost: cost,
                category: category, // weapon, vitality, or spirit
                image: item.image || item.image_webp,
                imageOptimized: imageUrls?.primary,
                imageFallback: imageUrls?.fallback || item.image || item.image_webp || null,
                usage: usageCount,
                usagePercent: usagePercent,
                winRate: winRate,
                matches: matches,
                wins: itemStatData ? itemStatData.wins : 0,
                hasData: !!buildData || !!itemStatData,
                hasWinData: !!itemStatData
            };
        })
        ;
    
    // Apply filters
    let filteredItems = items.filter(item => {
        // Hide items without win rate data
        if (!item.hasWinData || item.winRate <= 0) {
            return false;
        }
        
        // Category filter
        if (window.itemStatsState.categoryFilter !== 'all' && 
            item.category !== window.itemStatsState.categoryFilter) {
            return false;
        }
        
        // Tier filter
        if (window.itemStatsState.tierFilter !== 'all' && 
            item.tier !== parseInt(window.itemStatsState.tierFilter)) {
            return false;
        }
        
        return true;
    });
    
    // Apply sorting
    filteredItems.sort((a, b) => {
        let comparison = 0;
        
        switch (window.itemStatsState.sortBy) {
            case 'name':
                comparison = a.name.localeCompare(b.name);
                break;
            case 'winrate':
                comparison = (a.winRate || 0) - (b.winRate || 0);
                break;
            case 'usage':
                comparison = a.usage - b.usage;
                break;
            case 'pickrate':
                comparison = a.usagePercent - b.usagePercent;
                break;
            default:
                comparison = a.usage - b.usage;
        }
        
        // Apply sort order
        return window.itemStatsState.sortOrder === 'desc' ? -comparison : comparison;
    });
    
    
    // Output debug information
    
    // Count by status
    const optimizedItems = window.itemImageMappings.filter(m => m.status === 'optimized').length;
    const fallbackOnlyItems = window.itemImageMappings.filter(m => m.status === 'fallback_only').length;
    
    
    // Show mismatches (only for optimized items)
    const mismatches = window.itemImageMappings.filter(m => 
        m.status === 'optimized' &&
        m.apiCategory !== 'none' && m.apiCategory !== 'unknown' && 
        m.apiCategory !== m.detectedCategory && 
        !m.apiCategory.includes(m.detectedCategory)
    );
    
    if (mismatches.length > 0) {
        console.table(mismatches.slice(0, 10)); // Show first 10 mismatches
    } else {
    }
    
    // Show items without API images
    const noApiImage = window.itemImageMappings.filter(m => m.apiImage === 'NO API IMAGE');
    if (noApiImage.length > 0) {
        console.table(noApiImage.slice(0, 10)); // Show first 10
    }
    
    // Show fallback-only items
    const fallbackItems = window.itemImageMappings.filter(m => m.status === 'fallback_only');
    if (fallbackItems.length > 0) {
        console.table(fallbackItems.map(m => ({ name: m.name, reason: 'No optimized image available' })));
    }
    
    // Store in window for manual inspection
    
    const tierColors = {
        1: '#22c55e',  // Green - T1
        2: '#3b82f6',  // Blue - T2
        3: '#a855f7',  // Purple - T3
        4: '#ef4444'   // Red - T4
    };
    
    const categoryColors = {
        'weapon': '#f97316',   // Orange
        'vitality': '#22c55e',  // Green
        'spirit': '#a855f7'     // Purple
    };
    
    let html = `
        <div>
            <!-- Filter Controls -->
            <div class="item-stats-filters">
                <div class="flex-wrap">
                    <div class="filter-group">
                        <label class="filter-label">Hero</label>
                        <select id="itemHeroFilter" class="form-input">
                            <option value="all">All Heroes</option>
                            ${heroesData && heroesData.length > 0 ?
                                heroesData
                                    .sort((a, b) => a.name.localeCompare(b.name))
                                    .map(hero => `<option value="${hero.id}" ${window.itemStatsState.heroFilter === hero.id.toString() ? 'selected' : ''}>${hero.name}</option>`)
                                    .join('')
                                : ''
                            }
                        </select>
                    </div>
                    <div class="filter-group">
                        <label class="filter-label">Category</label>
                        <select id="itemCategoryFilter" class="form-input">
                            <option value="all">All Categories</option>
                            <option value="weapon" ${window.itemStatsState.categoryFilter === 'weapon' ? 'selected' : ''}>Weapon</option>
                            <option value="vitality" ${window.itemStatsState.categoryFilter === 'vitality' ? 'selected' : ''}>Vitality</option>
                            <option value="spirit" ${window.itemStatsState.categoryFilter === 'spirit' ? 'selected' : ''}>Spirit</option>
                        </select>
                    </div>
                    <div class="filter-group">
                        <label class="filter-label">Tier</label>
                        <select id="itemTierFilter" class="form-input">
                            <option value="all">All Tiers</option>
                            <option value="1" ${window.itemStatsState.tierFilter === '1' ? 'selected' : ''}>Tier 1</option>
                            <option value="2" ${window.itemStatsState.tierFilter === '2' ? 'selected' : ''}>Tier 2</option>
                            <option value="3" ${window.itemStatsState.tierFilter === '3' ? 'selected' : ''}>Tier 3</option>
                            <option value="4" ${window.itemStatsState.tierFilter === '4' ? 'selected' : ''}>Tier 4</option>
                        </select>
                    </div>
                    <div class="filter-group">
                        <label class="filter-label">Sort By</label>
                        <select id="itemSortBy" class="form-input">
                            <option value="name" ${window.itemStatsState.sortBy === 'name' ? 'selected' : ''}>Name</option>
                            <option value="winrate" ${window.itemStatsState.sortBy === 'winrate' ? 'selected' : ''}>Win Rate</option>
                            <option value="usage" ${window.itemStatsState.sortBy === 'usage' ? 'selected' : ''}>Usage</option>
                            <option value="pickrate" ${window.itemStatsState.sortBy === 'pickrate' ? 'selected' : ''}>Pick %</option>
                        </select>
                    </div>
                    <div class="filter-group">
                        <label class="filter-label">Order</label>
                        <button id="itemSortOrder" class="btn">
                            ${window.itemStatsState.sortOrder === 'desc' ? '↓ DESC' : '↑ ASC'}
                        </button>
                    </div>
                    <div class="filter-group">
                        <label class="filter-label">View</label>
                        <div class="view-toggle">
                            <button id="itemViewCards" class="btn ${window.itemStatsState.view === 'cards' ? 'btn-active' : ''}">CARDS</button>
                            <button id="itemViewTable" class="btn ${window.itemStatsState.view === 'table' ? 'btn-active' : ''}">TABLE</button>
                        </div>
                    </div>
                </div>
                
                <!-- Stats Summary -->
                <div class="stats-summary">
                    <div>
                        <div class="stat-val text-accent">${filteredItems.length}</div>
                        <div class="stat-label">Showing</div>
                    </div>
                    <div>
                        <div class="stat-val">${items.length}</div>
                        <div class="stat-label">Total Items</div>
                    </div>
                    <div>
                        <div class="stat-val text-success">${filteredItems.filter(i => i.hasData).length}</div>
                        <div class="stat-label">With Stats</div>
                    </div>
                </div>
            </div>
            
            ${window.itemStatsState.view === 'cards' ?
                `<div class="ui-card-grid grid-auto" style="grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));">` :
                `<div class="ui-table-wrapper">
                    <table class="ui-data-table">
                        <thead>
                            <tr>
                                <th class="ui-th">#</th>
                                <th class="ui-th">Name</th>
                                <th class="ui-th text-center">Tier</th>
                                <th class="ui-th hide-mobile text-center">Category</th>
                                <th class="ui-th text-center">
                                    Win%${window.itemStatsState.heroFilter !== 'all' && heroesData ?
                                        `<br><span class="t-sm">(as ${heroesData.find(h => h.id.toString() === window.itemStatsState.heroFilter)?.name || 'Hero'})</span>` :
                                        ''
                                    }
                                </th>
                                <th class="ui-th text-center">Usage</th>
                                <th class="ui-th hide-mobile text-center">Pick %</th>
                            </tr>
                        </thead>
                        <tbody>`
            }
    `;
    
    filteredItems.forEach((item, index) => {
        if (window.itemStatsState.view === 'cards') {
            // Card view
            html += `
                <div class="item-card card-hover">
                    <!-- Card Header -->
                    <div class="flex-gap flex-start">
                        ${(item.imageOptimized || item.imageFallback) ? `
                            <img src="${item.imageOptimized || item.imageFallback}" alt="${item.name}" loading="lazy"
                                onerror="this.onerror=null; this.style.display='none'; this.nextElementSibling.style.display='flex';"
                                class="item-img">
                            <div class="item-img item-img-fallback" style="display: none;">🛡️</div>
                        ` : `
                            <div class="item-img item-img-fallback">🛡️</div>
                        `}

                        <div class="flex-fill">
                            <div class="flex-gap">
                                <span class="ui-badge">#${index + 1}</span>
                                <span class="ui-badge" style="border-color: ${tierColors[item.tier] || '#666'};">T${item.tier}</span>
                                <span class="ui-badge" style="border-color: ${categoryColors[item.category] || '#666'};">${item.category}</span>
                            </div>
                            <h3 class="t-lg truncate" title="${item.name}">${window.abbreviateName ? window.abbreviateName(item.name, 14) : item.name}</h3>
                            <div class="cost">💰 ${item.cost.toLocaleString()} souls</div>
                        </div>
                    </div>

                    <!-- Card Stats -->
                    <div class="card-stats grid-3 text-center">
                        <div>
                            <div class="stat-val" style="color: ${item.winRate >= 52 ? '#22c55e' : item.winRate >= 48 ? '#fbbf24' : '#ef4444'};">${item.winRate.toFixed(1)}%</div>
                            <div class="stat-label">Win Rate</div>
                        </div>
                        <div>
                            <div class="stat-val">${item.usagePercent.toFixed(1)}%</div>
                            <div class="stat-label">Usage</div>
                        </div>
                        <div>
                            <div class="stat-val">${item.usagePercent.toFixed(1)}%</div>
                            <div class="stat-label">Pick Rate</div>
                        </div>
                    </div>

                    ${item.hasWinData && item.matches > 0 ? `
                        <div class="match-count">Based on ${item.matches.toLocaleString()} matches</div>
                    ` : ''}
                </div>
            `;
        } else {
            // Table view
            html += `
                <tr class="ui-tr">
                    <td class="ui-td muted t-bold">${index + 1}</td>
                    <td class="ui-td">
                        <div class="flex-gap">
                            ${(item.imageOptimized || item.imageFallback) ? `
                                <img src="${item.imageOptimized || item.imageFallback}" alt="${item.name}" loading="lazy"
                                    onerror="this.onerror=null; this.style.display='none'; this.nextElementSibling.style.display='flex';"
                                    class="item-img-sm">
                                <div class="item-img-sm item-img-fallback" style="display: none;">🛡️</div>
                            ` : `
                                <div class="item-img-sm item-img-fallback">🛡️</div>
                            `}
                            <div>
                                <div class="t-md t-bold truncate" title="${item.name}">${window.abbreviateName ? window.abbreviateName(item.name, 14) : item.name}</div>
                                <div class="t-sm">💰 ${item.cost.toLocaleString()}</div>
                            </div>
                        </div>
                    </td>
                    <td class="ui-td text-center"><span class="ui-badge" style="border-color: ${tierColors[item.tier] || '#666'};">T${item.tier}</span></td>
                    <td class="ui-td hide-mobile text-center"><span class="ui-badge" style="border-color: ${categoryColors[item.category] || '#666'};">${item.category}</span></td>
                    <td class="ui-td text-center">
                        ${item.hasWinData && item.winRate > 0 ? `
                            <span class="t-bold" style="color: ${item.winRate >= 52 ? '#22c55e' : item.winRate >= 48 ? '#fbbf24' : '#ef4444'};">${item.winRate.toFixed(1)}%</span>
                        ` : `<span class="muted">-</span>`}
                    </td>
                    <td class="ui-td text-center t-bold">
                        ${item.usage > 0 ? `
                            <div>${item.usage.toLocaleString()}</div>
                            <div class="t-sm">builds</div>
                        ` : `<span class="muted">-</span>`}
                    </td>
                    <td class="ui-td hide-mobile text-center">
                        ${item.usagePercent > 0 ? `
                            <span class="t-bold" style="color: ${item.usagePercent >= 10 ? '#22c55e' : item.usagePercent >= 5 ? '#fbbf24' : 'var(--text-secondary)'};">${item.usagePercent.toFixed(2)}%</span>
                        ` : `<span class="muted">-</span>`}
                    </td>
                </tr>
            `;
        }
    });
    
    // Close the container based on view type
    if (window.itemStatsState.view === 'cards') {
        html += `</div>`;
    } else {
        html += `
                    </tbody>
                </table>
            </div>`;
    }
    
    html += `
            <div class="legend">
                <div class="legend-grid">
                    <div>
                        <strong>Legend:</strong>
                        <div class="muted">
                            <div>• <span style="color: #22c55e;">Green</span> = High win rate (≥52%)</div>
                            <div>• <span style="color: #fbbf24;">Yellow</span> = Average (48-52%)</div>
                            <div>• <span style="color: #ef4444;">Red</span> = Low win rate (&lt;48%)</div>
                        </div>
                    </div>
                    <div>
                        <strong>Tiers:</strong>
                        <div class="muted">
                            <div>• T1 = Weapon items (500 souls)</div>
                            <div>• T2 = Vitality items (1,250+ souls)</div>
                            <div>• T3 = Spirit items (3,000+ souls)</div>
                            <div>• T4 = Flex items (6,200+ souls)</div>
                        </div>
                    </div>
                </div>
            </div>
            
        </div>
    `;
    
    container.innerHTML = html;
    
    // Add event listeners for filters and sorting
    const heroFilter = document.getElementById('itemHeroFilter');
    const categoryFilter = document.getElementById('itemCategoryFilter');
    const tierFilter = document.getElementById('itemTierFilter');
    const sortBy = document.getElementById('itemSortBy');
    const sortOrder = document.getElementById('itemSortOrder');
    const viewCards = document.getElementById('itemViewCards');
    const viewTable = document.getElementById('itemViewTable');
    
    if (heroFilter) {
        heroFilter.addEventListener('change', async (e) => {
            window.itemStatsState.heroFilter = e.target.value;
            
            // Show loading state
            container.innerHTML = `
                <div class="ui-state-container">
                    <div class="spinner"></div>
                    <p class="ui-state-text">Loading hero-specific statistics...</p>
                </div>
            `;
            
            // Refetch data with hero filter
            const heroStatsData = await fetchItemStatistics(window.itemStatsState.heroFilter);
            displaySimpleItemTable(container, itemsData, heroStatsData.buildStats, heroStatsData.itemStats, heroStatsData.totalBuilds, heroesData);
        });
    }
    
    if (categoryFilter) {
        categoryFilter.addEventListener('change', (e) => {
            window.itemStatsState.categoryFilter = e.target.value;
            displaySimpleItemTable(container, itemsData, buildStats, itemStats, totalBuilds, heroesData);
        });
    }
    
    if (tierFilter) {
        tierFilter.addEventListener('change', (e) => {
            window.itemStatsState.tierFilter = e.target.value;
            displaySimpleItemTable(container, itemsData, buildStats, itemStats, totalBuilds, heroesData);
        });
    }
    
    if (sortBy) {
        sortBy.addEventListener('change', (e) => {
            window.itemStatsState.sortBy = e.target.value;
            displaySimpleItemTable(container, itemsData, buildStats, itemStats, totalBuilds, heroesData);
        });
    }
    
    if (sortOrder) {
        sortOrder.addEventListener('click', () => {
            window.itemStatsState.sortOrder = window.itemStatsState.sortOrder === 'desc' ? 'asc' : 'desc';
            displaySimpleItemTable(container, itemsData, buildStats, itemStats, totalBuilds, heroesData);
        });
    }
    
    // View toggle event handlers
    if (viewCards) {
        viewCards.addEventListener('click', () => {
            window.itemStatsState.view = 'cards';
            displaySimpleItemTable(container, itemsData, buildStats, itemStats, totalBuilds, heroesData);
        });
    }
    
    if (viewTable) {
        viewTable.addEventListener('click', () => {
            window.itemStatsState.view = 'table';
            displaySimpleItemTable(container, itemsData, buildStats, itemStats, totalBuilds, heroesData);
        });
    }
    
}

// Export for global access
window.loadItemStats = initializeItemStats;