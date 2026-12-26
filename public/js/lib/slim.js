/** Trims API asset records to the fields the app uses. Shared by the snapshot script and the browser. */

/** abilities: Map of ability class name -> API record, to resolve the hero's four abilities. */
export function slimHero(h, abilities) {
    return {
        id: h.id,
        name: h.name,
        slug: h.class_name?.replace(/^hero_/, '') ?? '',
        role: h.description?.role ?? '',
        tags: h.tags ?? [],
        type: h.hero_type ?? '',
        color: h.colors?.style_hex ?? '#777777',
        icon: h.images?.icon_image_small_webp ?? h.images?.minimap_image_webp ?? '',
        card: h.images?.icon_hero_card_webp ?? h.images?.icon_hero_card ?? '',
        // in_development stays set on some released heroes, so it is not used here.
        playable: Boolean(h.player_selectable && !h.disabled),
        abilities: ['signature1', 'signature2', 'signature3', 'signature4']
            .map((slot) => abilities?.get(h.items?.[slot]))
            .filter((a) => a?.name)
            .map((a) => ({ id: a.id, name: a.name }))
    };
}

/** Plain-text ability description, cut at a sentence end near 200 characters. */
export function abilityText(a) {
    const text = String(a?.description?.desc ?? '').replace(/<[^>]*>/g, ' ').replace(/\{[^}]*\}/g, '').replace(/\s+/g, ' ').replace(/ ([.,])/g, '$1').trim();
    if (text.length <= 200) return text;
    const cut = text.slice(0, 200);
    return cut.includes('. ') ? cut.slice(0, cut.lastIndexOf('. ') + 1) : `${cut.slice(0, cut.lastIndexOf(' '))}…`;
}

export function slimItem(i) {
    return {
        id: i.id,
        name: i.name,
        slot: i.item_slot_type ?? '',
        tier: i.item_tier ?? 0,
        cost: i.cost ?? 0,
        active: Boolean(i.is_active_item),
        icon: i.shop_image_small_webp ?? i.shop_image_webp ?? i.image_webp ?? '',
        // Unnamed test items carry their class name ("upgrade_...") as the name.
        shopable: Boolean(i.shopable && !i.disabled && !/^upgrade_/.test(i.name ?? ''))
    };
}

export function slimRank(r) {
    return { tier: r.tier, name: r.name, color: r.color, image: r.images?.small_webp ?? r.images?.large_webp ?? '' };
}
