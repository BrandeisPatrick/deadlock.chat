/**
 * Centralized UI Component Definitions
 *
 * Provides reusable, mobile-responsive component templates.
 * All components auto-adapt to mobile viewport using CSS classes
 * instead of hardcoded inline styles where possible.
 *
 * Usage:
 *   const html = UIComponents.statCard({ label: 'Win Rate', value: '52.3%', color: 'var(--success)' });
 *   const html = UIComponents.dataTable({ headers: [...], rows: [...] });
 */
(function () {
    'use strict';

    const UIComponents = {

        // ─── State Components ────────────────────────────────────

        /**
         * Loading spinner with message
         * @param {string} message
         */
        loading: function (message) {
            message = message || 'Loading...';
            return '<div class="ui-state-container">' +
                '<div class="spinner" style="margin: 0 auto 1rem;"></div>' +
                '<p class="ui-state-text">' + message + '</p>' +
                '</div>';
        },

        /**
         * Error state with retry button
         * @param {object} opts - { title, message, onRetry }
         */
        error: function (opts) {
            opts = opts || {};
            var title = opts.title || 'Something went wrong';
            var message = opts.message || 'An error occurred.';
            var retryFn = opts.onRetry || '';
            var retryHtml = retryFn
                ? '<button onclick="' + retryFn + '" class="btn" style="margin-top: 1rem;">Retry</button>'
                : '';
            return '<div class="ui-state-container">' +
                '<div class="ui-state-icon">&#10060;</div>' +
                '<h3 class="ui-state-title">' + title + '</h3>' +
                '<p class="ui-state-message">' + message + '</p>' +
                retryHtml +
                '</div>';
        },

        /**
         * Empty state with icon and message
         * @param {object} opts - { icon, title, message }
         */
        empty: function (opts) {
            opts = opts || {};
            return '<div class="ui-state-container">' +
                '<div class="ui-state-icon">' + (opts.icon || '&#128566;') + '</div>' +
                '<h3 class="ui-state-title">' + (opts.title || 'No Data') + '</h3>' +
                '<p class="ui-state-message">' + (opts.message || '') + '</p>' +
                '</div>';
        },

        // ─── Data Display Components ─────────────────────────────

        /**
         * Stat card (used in player profiles, match details, etc.)
         * @param {object} opts - { label, value, icon, color, subtitle }
         */
        statCard: function (opts) {
            opts = opts || {};
            var colorStyle = opts.color ? 'color:' + opts.color + ';' : '';
            var iconHtml = opts.icon ? '<div class="ui-stat-icon">' + opts.icon + '</div>' : '';
            var subtitleHtml = opts.subtitle ? '<div class="ui-stat-subtitle">' + opts.subtitle + '</div>' : '';
            return '<div class="ui-stat-card">' +
                iconHtml +
                '<div class="ui-stat-info">' +
                '<div class="ui-stat-value" style="' + colorStyle + '">' + (opts.value || '—') + '</div>' +
                '<div class="ui-stat-label">' + (opts.label || '') + '</div>' +
                subtitleHtml +
                '</div>' +
                '</div>';
        },

        /**
         * Badge/tag component
         * @param {object} opts - { text, color, bgColor }
         */
        badge: function (opts) {
            opts = opts || {};
            var style = '';
            if (opts.color) style += 'color:' + opts.color + ';';
            if (opts.bgColor) style += 'background:' + opts.bgColor + ';';
            if (opts.borderColor) style += 'border-color:' + opts.borderColor + ';';
            return '<span class="ui-badge" style="' + style + '">' + (opts.text || '') + '</span>';
        },

        /**
         * Name display — auto-abbreviates on mobile
         * @param {object} opts - { name, maxLen, cssClass, isPlayerName }
         */
        name: function (opts) {
            opts = opts || {};
            var displayName;
            if (opts.isPlayerName) {
                displayName = window.truncatePlayerName
                    ? window.truncatePlayerName(opts.name, opts.maxLen)
                    : (opts.name || 'Unknown');
            } else {
                displayName = window.abbreviateName
                    ? window.abbreviateName(opts.name, opts.maxLen)
                    : (opts.name || 'Unknown');
            }
            var cls = 'ui-name' + (opts.cssClass ? ' ' + opts.cssClass : '');
            return '<span class="' + cls + '" title="' + (opts.name || '') + '">' + displayName + '</span>';
        },

        /**
         * Avatar with fallback initials
         * @param {object} opts - { src, alt, size, borderColor }
         */
        avatar: function (opts) {
            opts = opts || {};
            var size = opts.size || 40;
            var initials = (opts.alt || '?').substring(0, 2).toUpperCase();
            return '<div class="ui-avatar" style="width:' + size + 'px;height:' + size + 'px;' +
                (opts.borderColor ? 'border-color:' + opts.borderColor + ';' : '') + '">' +
                (opts.src
                    ? '<img src="' + opts.src + '" alt="' + (opts.alt || '') + '" class="ui-avatar-img"' +
                      ' onerror="this.style.display=\'none\';this.nextElementSibling.style.display=\'flex\';">' +
                      '<div class="ui-avatar-fallback" style="display:none;">' + initials + '</div>'
                    : '<div class="ui-avatar-fallback">' + initials + '</div>') +
                '</div>';
        },

        // ─── Layout Components ───────────────────────────────────

        /**
         * Responsive data table
         * @param {object} opts - { headers: [{label, align, hideOnMobile}], rows: [string[]], cssClass }
         */
        dataTable: function (opts) {
            opts = opts || {};
            var headers = opts.headers || [];
            var rows = opts.rows || [];
            var cls = 'ui-data-table' + (opts.cssClass ? ' ' + opts.cssClass : '');

            var thead = '<thead><tr>';
            headers.forEach(function (h) {
                var align = h.align || 'left';
                var mobileClass = h.hideOnMobile ? ' ui-hide-mobile' : '';
                thead += '<th class="ui-th' + mobileClass + '" style="text-align:' + align + ';">' + h.label + '</th>';
            });
            thead += '</tr></thead>';

            var tbody = '<tbody>';
            rows.forEach(function (row) {
                tbody += '<tr class="ui-tr">';
                // row is expected to be an array of cell HTML strings
                if (Array.isArray(row)) {
                    row.forEach(function (cell, i) {
                        var mobileClass = (headers[i] && headers[i].hideOnMobile) ? ' ui-hide-mobile' : '';
                        var align = (headers[i] && headers[i].align) ? headers[i].align : 'left';
                        tbody += '<td class="ui-td' + mobileClass + '" style="text-align:' + align + ';">' + cell + '</td>';
                    });
                }
                tbody += '</tr>';
            });
            tbody += '</tbody>';

            return '<div class="ui-table-wrapper">' +
                '<table class="' + cls + '">' + thead + tbody + '</table>' +
                '</div>';
        },

        /**
         * Responsive card grid container
         * @param {object} opts - { cards: string[], minWidth, cssClass }
         */
        cardGrid: function (opts) {
            opts = opts || {};
            var minW = opts.minWidth || 140;
            var cls = 'ui-card-grid' + (opts.cssClass ? ' ' + opts.cssClass : '');
            return '<div class="' + cls + '" style="grid-template-columns:repeat(auto-fill,minmax(' + minW + 'px,1fr));">' +
                (opts.cards || []).join('') +
                '</div>';
        },

        /**
         * Stats grid (row of stat cards)
         * @param {object} opts - { stats: [{label, value, icon, color}] }
         */
        statsGrid: function (opts) {
            opts = opts || {};
            var cards = (opts.stats || []).map(function (s) {
                return UIComponents.statCard(s);
            }).join('');
            return '<div class="ui-stats-grid">' + cards + '</div>';
        },

        // ─── Interactive Components ──────────────────────────────

        /**
         * Action button
         * @param {object} opts - { label, onclick, icon, variant, size }
         */
        button: function (opts) {
            opts = opts || {};
            var variant = opts.variant || 'default';
            var size = opts.size || 'md';
            var cls = 'btn ui-btn ui-btn-' + variant + ' ui-btn-' + size;
            var iconHtml = opts.icon ? '<span class="ui-btn-icon">' + opts.icon + '</span>' : '';
            return '<button class="' + cls + '"' +
                (opts.onclick ? ' onclick="' + opts.onclick + '"' : '') +
                (opts.id ? ' id="' + opts.id + '"' : '') +
                '>' + iconHtml +
                '<span>' + (opts.label || '') + '</span>' +
                '</button>';
        },

        /**
         * Filter/control bar
         * @param {object} opts - { controls: string[] }
         */
        controlBar: function (opts) {
            opts = opts || {};
            return '<div class="ui-control-bar">' +
                (opts.controls || []).join('') +
                '</div>';
        }
    };

    // Expose globally
    window.UIComponents = UIComponents;
})();
