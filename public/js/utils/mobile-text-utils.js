/**
 * Mobile Text Utilities
 * Provides name abbreviation and truncation for mobile viewports.
 * All functions are no-ops on desktop — they return the original text unchanged.
 */
(function () {
    'use strict';

    const MOBILE_BREAKPOINT = 768;

    /**
     * Check if the current viewport is mobile-sized.
     */
    function isMobileViewport() {
        return window.innerWidth <= MOBILE_BREAKPOINT;
    }

    /**
     * Abbreviate a multi-word name for mobile display.
     *
     * Examples:
     *   "Lady Geist"       → "L. Geist"
     *   "Mo & Krill"       → "Mo & K."
     *   "Seven"            → "Seven"
     *   "Pocket"           → "Pocket"
     *   "Very Long Single" → "V. Long Single"
     *
     * On desktop, returns the name unchanged.
     *
     * @param {string} name   - The full name
     * @param {number} maxLen - Max characters before abbreviation kicks in (default 12)
     * @returns {string}
     */
    function abbreviateName(name, maxLen) {
        if (!name) return 'Unknown';
        if (typeof maxLen === 'undefined') maxLen = 12;
        if (!isMobileViewport()) return name;
        if (name.length <= maxLen) return name;

        // Split on whitespace
        var parts = name.split(/\s+/);
        if (parts.length >= 2) {
            // Skip connectors like "&", "and"
            if (parts[0].length <= 2) {
                // Short first word (e.g. "Mo") — keep it, abbreviate second
                if (parts.length >= 3) {
                    return parts[0] + ' ' + parts[1] + ' ' + parts[2][0] + '.';
                }
                return parts[0] + ' ' + parts[1][0] + '.';
            }
            // Abbreviate first word to initial
            return parts[0][0] + '. ' + parts.slice(1).join(' ');
        }

        // Single long word — truncate with ellipsis
        return name.substring(0, maxLen - 1) + '\u2026';
    }

    /**
     * Truncate a player name for mobile.
     * Steam allows very long display names — this caps them.
     * On desktop, returns the name unchanged.
     *
     * @param {string} name   - The player display name
     * @param {number} maxLen - Max length before truncation (default 16)
     * @returns {string}
     */
    function truncatePlayerName(name, maxLen) {
        if (!name) return 'Unknown Player';
        if (typeof maxLen === 'undefined') maxLen = 16;
        if (!isMobileViewport()) return name;
        if (name.length <= maxLen) return name;
        return name.substring(0, maxLen - 1) + '\u2026';
    }

    /**
     * Truncate any text to a max length with ellipsis.
     * Always truncates regardless of viewport.
     *
     * @param {string} text
     * @param {number} maxLen
     * @returns {string}
     */
    function truncateText(text, maxLen) {
        if (!text) return '';
        if (typeof maxLen === 'undefined') maxLen = 20;
        if (text.length <= maxLen) return text;
        return text.substring(0, maxLen - 1) + '\u2026';
    }

    // Expose globally
    window.abbreviateName = abbreviateName;
    window.truncatePlayerName = truncatePlayerName;
    window.truncateText = truncateText;
    window.isMobileViewport = isMobileViewport;

    window.MobileTextUtils = {
        abbreviateName: abbreviateName,
        truncatePlayerName: truncatePlayerName,
        truncateText: truncateText,
        isMobileViewport: isMobileViewport
    };
})();
