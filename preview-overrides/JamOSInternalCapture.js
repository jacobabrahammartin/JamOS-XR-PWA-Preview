//#region Internal JamOS frame source
// Composites JamOS into a dedicated capture canvas without creating a second
// Three.js scene renderer. The guide is outside <body> and is never copied.
const CAPTURE_FRAME_RATE = 30;
const MIN_OVERLAY_REFRESH_INTERVAL_MS = 4_000;
const OVERLAY_REFRESH_DELAY_MS = 1_200;

function collectSameOriginCssText() {
    let cssText = '';
    for (const sheet of document.styleSheets) {
        try {
            for (const rule of sheet.cssRules ?? [])
                cssText += rule.cssText + '\n';
        }
        catch {
            // Cross-origin stylesheets are omitted; the recording must continue.
        }
    }
    return cssText;
}

function removeCaptureExcludedNodes(root) {
    root.querySelectorAll(
        'canvas, video, script, iframe, [data-jamos-capture-guide], .jamos-magnifier-root',
    ).forEach(node => node.remove());
}

class JamOSAudioCapture {
    constructor() {
        this.context = null;
        this.destination = null;
        this.sources = new Map();
        this.soundAuthority = null;
        this.nextRefresh = -Infinity;
    }

    async start() {
        const AudioContextConstructor = window.AudioContext ?? window.webkitAudioContext;
        if (typeof AudioContextConstructor !== 'function')
            return null;

        try {
            this.context = new AudioContextConstructor();
            this.destination = this.context.createMediaStreamDestination();
            await this.context.resume().catch(() => undefined);
            const soundModule = await import('./JamOSSystemSounds.js?v=capture-audio-1')
                .catch(() => null);
            this.soundAuthority = soundModule?.JamOSSystemSounds?.i ?? null;
            this.refresh();
            return this.destination.stream.getAudioTracks()[0] ?? null;
        }
        catch {
            this.dispose();
            return null;
        }
    }

    refresh() {
        if (!this.context || !this.destination)
            return;

        const elements = [
            ...document.querySelectorAll('audio, video'),
            ...this.soundAuthority?._pools?.values?.() ?? [],
        ].flatMap(pool => Array.isArray(pool) ? pool : [pool]);

        for (const element of new Set(elements)) {
            if (this.sources.has(element))
                continue;
            try {
                const source = this.context.createMediaElementSource(element);
                source.connect(this.context.destination);
                source.connect(this.destination);
                this.sources.set(element, source);
            }
            catch {
                // A media element already owned by another audio graph stays
                // on its original graph and cannot be duplicated safely.
            }
        }
        this.nextRefresh = performance.now() + 1_000;
    }

    dispose() {
        for (const source of this.sources.values()) {
            try {
                source.disconnect();
            }
            catch { }
        }
        this.sources.clear();
        void this.context?.close?.().catch?.(() => undefined);
        this.context = null;
        this.destination = null;
        this.soundAuthority = null;
    }
}

export class JamOSInternalCapture {
    constructor(target) {
        this.target = target;
        this.frameRate = Math.min(target.frameRate, CAPTURE_FRAME_RATE);
        this.canvas = document.createElement('canvas');
        this.canvas.width = target.width;
        this.canvas.height = target.height;
        this.context = this.canvas.getContext('2d', { alpha: false });
        this.overlay = null;
        this.surfaces = [];
        this.pending = false;
        this.closed = false;
        this.overlayDirty = true;
        this.overlayUnavailable = false;
        this.lastOverlay = -Infinity;
        this.lastFrame = -Infinity;
        this.nextSurfaceRefresh = -Infinity;
        this.audioCapture = null;
        this.audioTrack = null;
        this.nextAudioRefresh = -Infinity;
        this.overlayRefreshTimer = null;
        this.frames = 0;
        this.error = null;
        this.onFrame = this.onFrame.bind(this);
        this.onResize = this.onResize.bind(this);
        this.onMutation = this.onMutation.bind(this);
        this.mutationObserver = new MutationObserver(this.onMutation);
    }

    async start() {
        if (!this.context || typeof this.canvas.captureStream !== 'function')
            throw new Error('Internal canvas recording is unavailable in this browser');

        this.refreshSurfaces();

        // The stream is created before any DOM work. A snapshot failure or a
        // slow interface tree can no longer block recorder startup.
        this.stream = this.canvas.captureStream(this.frameRate);
        this.audioCapture = new JamOSAudioCapture();
        this.audioTrack = await this.audioCapture.start();
        if (this.audioTrack)
            this.stream.addTrack(this.audioTrack);
        window.addEventListener('jamos:capture-frame', this.onFrame);
        window.addEventListener('resize', this.onResize, { passive: true });
        this.mutationObserver.observe(document.body, {
            subtree: true,
            childList: true,
            attributes: true,
            attributeFilter: ['hidden', 'open', 'aria-expanded', 'data-state', 'data-jamos-state'],
        });

        // Do not wait for JamOS's normal renderer hook during startup.
        // The recorder may be invoked on the welcome/early screen before that
        // hook is active. A direct first composite makes initialization
        // deterministic and prevents the state machine from resetting.
        this.onFrame();

        // Defer the optional DOM layer until after the first capture composite.
        // It is never part of the startup critical path.
        this.scheduleOverlayRefresh();
        return this.stream;
    }

    onMutation() {
        if (!this.overlayUnavailable)
            this.overlayDirty = true;
    }

    onResize() {
        this.refreshSurfaces();
        if (!this.overlayUnavailable)
            this.overlayDirty = true;
    }

    refreshSurfaces() {
        const surfaces = [];
        for (const node of document.querySelectorAll('canvas, video')) {
            if (node.closest('[data-jamos-capture-guide], .jamos-magnifier-root'))
                continue;
            const rect = node.getBoundingClientRect();
            const style = getComputedStyle(node);
            if (rect.width <= 0 || rect.height <= 0
                || style.display === 'none'
                || style.visibility === 'hidden')
                continue;
            surfaces.push({
                node,
                left: rect.left,
                top: rect.top,
                width: rect.width,
                height: rect.height,
                opacity: Number(style.opacity) || 1,
                zIndex: Number.parseInt(style.zIndex, 10) || 0,
            });
        }
        surfaces.sort((a, b) => a.zIndex - b.zIndex);
        this.surfaces = surfaces;
        this.nextSurfaceRefresh = performance.now() + 1_000;
    }

    onFrame() {
        if (this.closed || this.error)
            return;

        const now = performance.now();
        if (now - this.lastFrame < 1_000 / this.frameRate - 1)
            return;
        this.lastFrame = now;

        try {
            if (now >= this.nextSurfaceRefresh)
                this.refreshSurfaces();
            if (this.audioCapture && now >= this.nextAudioRefresh)
                this.audioCapture.refresh();

            const ctx = this.context;
            const width = window.innerWidth;
            const height = window.innerHeight;
            const scale = Math.min(this.canvas.width / width, this.canvas.height / height);

            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.fillStyle = '#000';
            ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
            ctx.setTransform(
                scale,
                0,
                0,
                scale,
                (this.canvas.width - width * scale) / 2,
                (this.canvas.height - height * scale) / 2,
            );

            for (const surface of this.surfaces) {
                if (surface.node instanceof HTMLVideoElement
                    && surface.node.readyState < HTMLMediaElement.HAVE_CURRENT_DATA)
                    continue;
                ctx.globalAlpha = surface.opacity;
                ctx.drawImage(
                    surface.node,
                    surface.left,
                    surface.top,
                    surface.width,
                    surface.height,
                );
            }

            ctx.globalAlpha = 1;
            if (this.overlay)
                ctx.drawImage(this.overlay, 0, 0, width, height);

            if (!this.frames)
                ctx.getImageData(0, 0, 1, 1);

            this.frames++;
            clearTimeout(this.firstTimer);
            this.resolveFirst?.();
            this.resolveFirst = null;

            if (!this.overlayUnavailable
                && this.overlayDirty
                && !this.pending
                && now - this.lastOverlay >= MIN_OVERLAY_REFRESH_INTERVAL_MS) {
                this.scheduleOverlayRefresh();
            }
        }
        catch (error) {
            this.error = error;
            this.rejectFirst?.(error);
        }
    }

    scheduleOverlayRefresh() {
        if (this.closed || this.pending || this.overlayUnavailable)
            return;

        this.overlayDirty = false;
        const refresh = () => {
            this.overlayRefreshTimer = null;
            void this.refreshOverlay();
        };

        if (typeof window.requestIdleCallback === 'function')
            this.overlayRefreshTimer = window.requestIdleCallback(
                refresh,
                { timeout: 3_000 },
            );
        else
            this.overlayRefreshTimer = window.setTimeout(refresh, OVERLAY_REFRESH_DELAY_MS);
    }

    async refreshOverlay() {
        if (this.closed || this.pending || this.overlayUnavailable)
            return;

        this.pending = true;
        this.lastOverlay = performance.now();

        try {
            const width = window.innerWidth;
            const height = window.innerHeight;
            const clone = document.body.cloneNode(true);

            // Keep this snapshot deliberately lightweight. The previous
            // computed-style/resource-inlining walk was the source of the
            // startup freeze on Android and could abort the entire recording.
            removeCaptureExcludedNodes(clone);
            const cssText = collectSameOriginCssText();
            clone.setAttribute('xmlns', 'http://www.w3.org/1999/xhtml');
            const base = document.createElement('base');
            base.href = document.baseURI;
            clone.prepend(base);

            clone.style.setProperty('background', 'transparent', 'important');
            clone.style.setProperty('margin', '0', 'important');
            clone.style.setProperty('width', width + 'px', 'important');
            clone.style.setProperty('height', height + 'px', 'important');

            const xml = new XMLSerializer().serializeToString(clone);
            const safeCss = cssText.replaceAll(']]>', ']]]]><![CDATA[>');
            const styleBlock = safeCss
                ? '<style><![CDATA[' + safeCss + ']]></style>'
                : '';
            const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="'
                + width + '" height="' + height
                + '">' + styleBlock
                + '<foreignObject width="100%" height="100%">'
                + xml + '</foreignObject></svg>';

            const image = new Image();
            await new Promise((resolve, reject) => {
                image.onload = resolve;
                image.onerror = () => reject(
                    new Error('JamOS interface capture could not be rendered'),
                );
                image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
            });

            if (!this.closed)
                this.overlay = image;
        }
        catch {
            // The WebGL/video surfaces remain a valid JamOS recording even if
            // the optional DOM overlay cannot be rasterized on this browser.
            this.overlayUnavailable = true;
            this.overlayDirty = false;
        }
        finally {
            this.pending = false;
        }
    }

    dispose() {
        this.closed = true;
        clearTimeout(this.firstTimer);
        this.resolveFirst = null;
        this.rejectFirst = null;
        if (this.overlayRefreshTimer !== null) {
            globalThis.cancelIdleCallback?.(this.overlayRefreshTimer);
            globalThis.clearTimeout?.(this.overlayRefreshTimer);
            this.overlayRefreshTimer = null;
        }
        this.mutationObserver.disconnect();
        window.removeEventListener('jamos:capture-frame', this.onFrame);
        window.removeEventListener('resize', this.onResize);
        this.stream?.getTracks().forEach(track => track.stop());
        this.audioCapture?.dispose();
        this.audioCapture = null;
        this.audioTrack = null;
        this.overlay = null;
        this.surfaces = [];
    }
}
//#endregion
