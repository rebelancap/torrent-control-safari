// ---------------------------------------------------------------------------
// 1. Fetch a .torrent file on behalf of the background script. The file is
//    base64-encoded because Safari/Chrome can't pass a Blob through messaging.
// ---------------------------------------------------------------------------
const listener = (request, sender, sendResponse) => {
    if (request.type !== 'fetchTorrent') {
        return;
    }

    (async () => {
        try {
            const response = await fetch(request.url, {
                headers: new Headers({
                    'accept': 'application/x-bittorrent,application/octet-stream,*/*',
                }),
            });

            if (!response.ok) {
                sendResponse({ ok: false, status: response.status, statusText: response.statusText });
                return;
            }

            const blob = await response.blob();
            const dataUrl = await new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(reader.result);
                reader.onerror = () => reject(reader.error);
                reader.readAsDataURL(blob);
            });

            sendResponse({
                ok: true,
                status: response.status,
                statusText: response.statusText,
                content: { type: blob.type, data: dataUrl.slice(dataUrl.indexOf(',') + 1) },
            });
        } catch (e) {
            sendResponse({ ok: false, error: (e && e.message) ? e.message : String(e) });
        }
    })();

    return true; // keep the channel open for the async sendResponse
};

chrome.runtime.onMessage.addListener(listener);

// ---------------------------------------------------------------------------
// 2. iOS interaction: intercept taps on magnet / .torrent links and show a
//    native-style bottom sheet (categories + paused). iOS Safari has no
//    right-click menu, so this is the iOS stand-in. Touch devices only, so
//    the macOS native context menu is left completely untouched.
// ---------------------------------------------------------------------------
const TC_IS_TOUCH = matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;

const tcIsMagnet = (href) => /^magnet:/i.test(href);
const tcIsTorrentFile = (anchor) => {
    const href = anchor.href || '';
    const dl = anchor.getAttribute('download') || '';
    return /\.torrent\b/i.test(href) || /\.torrent\b/i.test(dl);
};

const tcEscape = (str) => String(str).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[c]));

const TC_FOLDER_SVG = '<svg viewBox="0 0 24 24" width="22" height="22" fill="#8e8e93" aria-hidden="true"><path d="M10 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-8l-2-2z"/></svg>';
const TC_PLUS_SVG = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="#0a84ff" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8" stroke-linecap="round"/></svg>';

let tcSheetHost = null;

const tcCloseSheet = () => {
    if (tcSheetHost) {
        tcSheetHost.remove();
        tcSheetHost = null;
    }
};

const tcToast = (message) => {
    const host = document.createElement('div');
    const shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML = `
        <style>
            .toast {
                position: fixed; left: 50%; bottom: 90px; transform: translateX(-50%);
                background: #1c1c1e; color: #fff; padding: 13px 20px; border-radius: 14px;
                font: 500 15px -apple-system, system-ui, sans-serif; z-index: 2147483647;
                box-shadow: 0 8px 30px rgba(0,0,0,.4); max-width: 80vw; text-align: center;
            }
        </style>
        <div class="toast">${message}</div>
    `;
    document.documentElement.appendChild(host);
    setTimeout(() => host.remove(), 2600);
};

const tcAdd = (url, options) => {
    chrome.runtime.sendMessage({ type: 'addTorrent', url: url, options: options });
    tcCloseSheet();
    tcToast('\u2713 Sent to qBittorrent');
};

const tcShowPicker = (url) => {
    chrome.runtime.sendMessage({ type: 'getAddContext' }, (ctx) => {
        if (chrome.runtime.lastError || !ctx) {
            tcToast('Torrent Control: could not reach the extension');
            return;
        }
        if (!ctx.configured) {
            tcToast('Torrent Control: set up your qBittorrent server first');
            return;
        }

        tcCloseSheet();

        // Categories, with the default one hoisted to the top.
        let labels = (ctx.supportsLabel ? ctx.labels : []) || [];
        if (ctx.defaultLabel && labels.includes(ctx.defaultLabel)) {
            labels = [ctx.defaultLabel, ...labels.filter((l) => l !== ctx.defaultLabel)];
        }

        const isMagnet = /^magnet:/i.test(url);
        const subtitle = labels.length ? '' : 'No labels set \u2014 just tap Add';

        const rows = labels.map((label, i) => `
            <button class="row cat" data-i="${i}">
                <span class="ico">${TC_FOLDER_SVG}</span>
                <span class="name">${tcEscape(label)}</span>
                ${ctx.defaultLabel === label ? '<span class="badge">Default</span>' : ''}
            </button>
        `).join('');

        const categorySection = labels.length
            ? `<div class="sec">Choose a label</div><div class="group">${rows}</div>`
            : `<div class="group"><button class="row solo" data-default="1"><span class="name solo-name">Add to qBittorrent</span></button></div>`;

        const servers = ctx.servers || [];
        const serverSection = servers.length > 1 ? `
            <div class="sec">Server</div>
            <div class="group">
                <div class="row server-row">
                    <span class="row-label">Send to</span>
                    <select id="tc-server" class="server-select" aria-label="Server">
                        ${servers.map((name, i) => `<option value="${i}"${i === ctx.currentServer ? ' selected' : ''}>${tcEscape(name)}</option>`).join('')}
                    </select>
                </div>
            </div>
        ` : '';

        const host = document.createElement('div');
        tcSheetHost = host;
        const shadow = host.attachShadow({ mode: 'open' });

        shadow.innerHTML = `
            <style>
                * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
                .backdrop {
                    position: fixed; inset: 0; background: rgba(0,0,0,.5);
                    z-index: 2147483646; display: flex; align-items: flex-end;
                    font-family: -apple-system, system-ui, sans-serif;
                }
                .sheet {
                    width: 100%; background: #1c1c1e; color: #fff;
                    border-radius: 18px 18px 0 0;
                    padding: 0 16px calc(16px + env(safe-area-inset-bottom));
                    max-height: 82vh; overflow-y: auto;
                    animation: tc-up .22s cubic-bezier(.2,.7,.3,1);
                }
                @keyframes tc-up { from { transform: translateY(100%); } to { transform: translateY(0); } }
                .grabber { width: 36px; height: 5px; border-radius: 3px; background: #5b5b60; margin: 8px auto 4px; }
                .head { padding: 6px 4px 14px; text-align: center; }
                .h-title { font-size: 17px; font-weight: 600; }
                .h-sub { font-size: 13px; color: #8e8e93; margin-top: 3px; }
                .h-url { font-size: 11px; color: #636366; margin-top: 6px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
                .sec { font-size: 13px; color: #8e8e93; padding: 8px 16px 6px; }
                .group {
                    background: #2c2c2e; border-radius: 12px; overflow: hidden; margin-bottom: 14px;
                }
                .row {
                    display: flex; align-items: center; gap: 12px; width: 100%;
                    text-align: left; border: 0; background: transparent; color: #fff;
                    font: 400 17px -apple-system, system-ui, sans-serif;
                    padding: 13px 16px; cursor: pointer; min-height: 52px;
                    position: relative;
                }
                .row + .row::before {
                    content: ''; position: absolute; top: 0; left: 50px; right: 0;
                    height: 1px; background: rgba(255,255,255,.09);
                }
                .row:active { background: rgba(255,255,255,.10); }
                .ico { flex: 0 0 22px; display: inline-flex; }
                .name { flex: 1 1 auto; }
                .solo-name { font-weight: 600; color: #0a84ff; text-align: center; }
                .row.solo { justify-content: center; }
                .badge {
                    font-size: 12px; font-weight: 600; color: #0a84ff;
                    background: rgba(10,132,255,.15); padding: 3px 8px; border-radius: 7px;
                }
                .add { flex: 0 0 22px; display: inline-flex; opacity: .9; }
                .toggle-row { justify-content: space-between; }
                .row-label { font-size: 17px; }
                .server-row { justify-content: space-between; }
                .server-select {
                    -webkit-appearance: none; appearance: none; border: 0;
                    background-color: transparent; color: #0a84ff;
                    font: 400 17px -apple-system, system-ui, sans-serif;
                    text-align: right; text-align-last: right;
                    padding: 0 20px 0 0; max-width: 62%;
                    background-repeat: no-repeat; background-position: right center;
                    background-image: url('data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="%230a84ff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 9l4-4 4 4M8 15l4 4 4-4"/></svg>');
                }
                .switch { width: 51px; height: 31px; border-radius: 999px; background: #39393d; position: relative; border: 0; padding: 0; flex: 0 0 51px; transition: background .18s; }
                .switch.on { background: #30d158; }
                .knob { position: absolute; top: 2px; left: 2px; width: 27px; height: 27px; border-radius: 50%; background: #fff; box-shadow: 0 2px 4px rgba(0,0,0,.25); transition: left .18s; }
                .switch.on .knob { left: 22px; }
                .cancel { justify-content: center; color: #0a84ff; font-weight: 600; }
            </style>
            <div class="backdrop">
                <div class="sheet">
                    <div class="grabber"></div>
                    <div class="head">
                        <div class="h-title">Add to qBittorrent</div>
                        ${subtitle ? '<div class="h-sub">' + subtitle + '</div>' : ''}
                        <div class="h-url">${tcEscape(isMagnet ? url.replace(/&.*/, '') : url)}</div>
                    </div>

                    ${serverSection}

                    <div class="group">
                        <div class="row toggle-row">
                            <span class="row-label">Add paused</span>
                            <button class="switch ${ctx.addPaused ? 'on' : ''}" id="tc-pause" aria-label="Add paused"><span class="knob"></span></button>
                        </div>
                    </div>

                    ${categorySection}

                    <div class="group">
                        <button class="row cancel" data-cancel="1">Cancel</button>
                    </div>
                </div>
            </div>
        `;

        let paused = !!ctx.addPaused;
        const serverSelect = shadow.getElementById('tc-server');
        const serverOpt = () => serverSelect ? { server: ~~serverSelect.value } : {};

        shadow.getElementById('tc-pause').addEventListener('click', (e) => {
            paused = !paused;
            e.currentTarget.classList.toggle('on', paused);
        });

        shadow.querySelectorAll('.cat').forEach((btn) => {
            btn.addEventListener('click', () => {
                tcAdd(url, { label: labels[~~btn.dataset.i], paused: paused, ...serverOpt() });
            });
        });

        const solo = shadow.querySelector('[data-default]');
        if (solo) {
            solo.addEventListener('click', () => tcAdd(url, { paused: paused, ...serverOpt() }));
        }

        shadow.querySelector('[data-cancel]').addEventListener('click', tcCloseSheet);

        const backdrop = shadow.querySelector('.backdrop');
        backdrop.addEventListener('click', (e) => {
            if (e.target === backdrop) tcCloseSheet();
        });

        document.documentElement.appendChild(host);
    });
};

// Pull the torrent-URL patterns (built-in tracker list + user custom regexes)
// and the "catch torrent URLs" flag from the background once, so the click
// handler can recognise download URLs that don't contain '.torrent' and decide
// synchronously whether to intercept.
let tcPatterns = [];
let tcCatchUrls = false;
chrome.runtime.sendMessage({ type: 'getMatchPatterns' }, (resp) => {
    if (chrome.runtime.lastError || !resp) return;
    tcCatchUrls = !!resp.catchUrls;
    tcPatterns = (resp.patterns || [])
        .map((p) => { try { return new RegExp(p.source, p.flags); } catch (e) { return null; } })
        .filter(Boolean);
});

// Custom-regex / tracker-pattern matches only count when "Catch torrent URLs"
// is enabled. (.torrent file links and magnets are handled separately.)
const tcPatternMatch = (href) => tcCatchUrls && tcPatterns.some((re) => re.test(href));

document.addEventListener('click', (event) => {
    const anchor = (event.target instanceof Element) ? event.target.closest('a[href]') : null;
    if (!anchor) return;

    const href = anchor.href;

    if (TC_IS_TOUCH) {
        // iOS: no context menu, so intercept magnet / .torrent / matched links
        // and show the picker (label, server, paused).
        if (!tcIsMagnet(href) && !tcIsTorrentFile(anchor) && !tcPatternMatch(href)) return;
        event.preventDefault();
        event.stopPropagation();
        tcShowPicker(href);
        return;
    }

    // macOS: when "Catch torrent URLs" is on, take over .torrent-style links and
    // add them with default options — no picker, no download, no right-click
    // needed. Intercepting the click here (instead of cancelling the navigation
    // via webRequest) keeps the tab and its content script stable, so the
    // follow-up .torrent fetch succeeds. Magnets and everything else are left
    // alone, and the right-click menu still offers the full options.
    if (!tcCatchUrls) return;
    if (!tcIsTorrentFile(anchor) && !tcPatternMatch(href)) return;
    event.preventDefault();
    event.stopPropagation();
    chrome.runtime.sendMessage({ type: 'addTorrent', url: href });
    tcToast('\u2713 Sent to qBittorrent');
}, true); // capture phase, to beat the page's own click handlers
