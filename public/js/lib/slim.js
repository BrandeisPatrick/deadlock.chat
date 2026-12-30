/** Trims API asset records to the fields the app uses. Shared by the snapshot script and the browser. */

/** The first address that can be a picture. Some records hold a broken one, such as `.../panorama:""`. */
const picture = (...urls) => urls.find((url) => /^https:\/\/[^\s"]+\.(webp|png|svg)$/.test(url ?? '')) ?? '';

/** abilities: Map of ability class name -> API record, to resolve the hero's four abilities. */
export function slimHero(h, abilities) {
    return {
        id: h.id,
        name: h.name,
        slug: h.class_name?.replace(/^hero_/, '') ?? '',
        role: h.description?.role ?? '',
        tags: h.tags ?? [],
        type: h.hero_type ?? '',
        // How hard the hero is to learn, from 1 to 4.
        complexity: h.complexity ?? null,
        color: h.colors?.style_hex ?? '#777777',
        icon: picture(h.images?.icon_image_small_webp, h.images?.minimap_image_webp),
        card: picture(h.images?.icon_hero_card_webp, h.images?.icon_hero_card),
        // in_development stays set on some released heroes, so it is not used here.
        playable: Boolean(h.player_selectable && !h.disabled),
        abilities: ['signature1', 'signature2', 'signature3', 'signature4']
            .map((slot) => abilities?.get(h.items?.[slot]))
            .filter((a) => a?.name)
            .map((a) => ({ id: a.id, name: a.name }))
    };
}

/** Plain-text ability description, cut at a sentence end near 200 characters. */
export const abilityText = (a) => textOf(a?.description?.desc);

/** What an item does, and which values it raises, without how much: the numbers change with every patch. */
export function itemText(i) {
    const gives = (i?.tooltip_sections ?? []).filter((part) => part.section_type === 'innate').flatMap((part) => part.section_attributes ?? [])
        .flatMap((row) => [...(row.elevated_properties ?? []), ...(row.properties ?? [])]).map((key) => i.properties?.[key])
        .filter((value) => value?.label && Number.parseFloat(value.value)).map((value) => textOf(value.label));
    const does = [...new Set(Object.values(i?.description ?? {}).map(textOf))].join(' ');
    return [textOf(does), gives.length ? `Gives ${[...new Set(gives)].join(', ')}.` : ''].filter(Boolean).join(' ');
}

function textOf(raw) {
    const text = String(raw ?? '').replace(/<[^>]*>/g, ' ').replace(/\{[^}]*\}/g, '').replace(/\s+/g, ' ').replace(/ ([.,])/g, '$1').trim();
    if (text.length <= 200) return text;
    const cut = text.slice(0, 200);
    return cut.includes('. ') ? cut.slice(0, cut.lastIndexOf('. ') + 1) : `${cut.slice(0, cut.lastIndexOf(' '))}…`;
}

/** Event items can arrive before their names do: "upgrade_hand_warmers" reads as "Hand Warmers". */
const itemName = (name) => !/^upgrade_/.test(name ?? '') ? name : name.slice(8).split('_')
    .map((word, i) => i && /^(a|an|and|at|in|of|the|to|yet)$/.test(word) ? word : word.charAt(0).toUpperCase() + word.slice(1)).join(' ');

export function slimItem(i) {
    return {
        id: i.id,
        name: itemName(i.name),
        slot: i.item_slot_type ?? '',
        tier: i.item_tier ?? 0,
        cost: i.cost ?? 0,
        active: Boolean(i.is_active_item),
        icon: picture(i.shop_image_small_webp, i.shop_image_webp, i.image_webp),
        // Test items and event gifts carry their class name ("upgrade_...") as the name. Neither is sold in the shop.
        shopable: Boolean(i.shopable && !i.disabled && !/^upgrade_/.test(i.name ?? ''))
    };
}

export function slimRank(r) {
    return { tier: r.tier, name: r.name, color: r.color, image: picture(r.images?.small_webp, r.images?.large_webp) };
}
