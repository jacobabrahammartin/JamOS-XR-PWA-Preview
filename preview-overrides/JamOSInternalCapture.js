import { CrossOriginResourceInliner } from './CrossOriginResourceInliner.js';

//#region Internal JamOS frame source
// Composites JamOS only. The guide lives outside <body> and is never copied.
export class JamOSInternalCapture {
    constructor(target) {
        this.target = target;
        this.frameRate = Math.min(target.frameRate, 30);
        this.canvas = document.createElement('canvas');
        this.canvas.width = target.width;
        this.canvas.height = target.height;
        this.context = this.canvas.getContext('2d', { alpha: false });
        this.inliner = new CrossOriginResourceInliner({ fetchTimeoutMs: 3000 });
        this.overlay = null;
        this.surfaces = [];
        this.pending = false;
        this.closed = false;
        this.overlayDirty = true;
        this.lastOverlay = -Infinity;
        this.lastFrame = -Infinity;
        this.nextSurfaceRefresh = -Infinity;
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
        await this.refreshOverlay();
        if (this.error)
            throw this.error;
        this.stream = this.canvas.captureStream(this.frameRate);
        window.addEventListener('jamos:capture-frame', this.onFrame);
        window.addEventListener('resize', this.onResize, { passive: true });
        this.mutationObserver.observe(document.body, {
            subtree: true,
            childList: true,
            attributes: true,
            attributeFilter: ['hidden', 'open', 'aria-expanded', 'data-state', 'data-jamos-state'],
        });
        await new Promise((resolve, reject) => {
            this.resolveFirst = resolve;
            this.rejectFirst = reject;
            this.firstTimer = setTimeout(
                () => reject(new Error('JamOS renderer did not deliver a capture frame')),
                10000,
            );
        });
        return this.stream;
    }

    onMutation() {
        this.overlayDirty = true;
    }

    onResize() {
        this.refreshSurfaces();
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
        this.nextSurfaceRefresh = performance.now() + 1000;
    }

    onFrame() {
        if (this.closed || this.error)
            return;
        const now = performance.now();
        if (now - this.lastFrame < 1000 / this.frameRate - 1)
            return;
        this.lastFrame = now;
        try {
            if (now >= this.nextSurfaceRefresh)
                this.refreshSurfaces();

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

            if (this.overlayDirty && !this.pending && now - this.lastOverlay >= 750)
                this.scheduleOverlayRefresh();
        }
        catch (error) {
            this.error = error;
            this.rejectFirst?.(error);
        }
    }

    scheduleOverlayRefresh() {
        this.overlayDirty = false;
        const refresh = () => void this.refreshOverlay();
        if (typeof window.requestIdleCallback === 'function')
            window.requestIdleCallback(refresh, { timeout: 1500 });
        else
            window.setTimeout(refresh, 250);
    }

    async refreshOverlay() {
        if (this.closed || this.pending)
            return;
        this.pending = true;
        this.lastOverlay = performance.now();
        try {
            const width = window.innerWidth;
            const height = window.innerHeight;
            const clone = document.body.cloneNode(true);
            await this.inliner.prepareCloneForSnapshot(document.body, clone, {
                removeSelectors: [
                    'canvas',
                    'video',
                    'script',
                    'iframe',
                    '[data-jamos-capture-guide]',
                    '.jamos-magnifier-root',
                ],
            });
            if (this.closed)
                return;
            clone.style.setProperty('background', 'transparent', 'important');
            clone.style.setProperty('margin', '0', 'important');
            clone.style.setProperty('width', width + 'px', 'important');
            clone.style.setProperty('height', height + 'px', 'important');
            const xml = new XMLSerializer().serializeToString(clone);
            const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="'
                + width + '" height="' + height
                + '"><foreignObject width="100%" height="100%">'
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
        catch (error) {
            if (!this.stream)
                this.error = error;
        }
        finally {
            this.pending = false;
        }
    }

    dispose() {
        this.closed = true;
        clearTimeout(this.firstTimer);
        this.mutationObserver.disconnect();
        window.removeEventListener('jamos:capture-frame', this.onFrame);
        window.removeEventListener('resize', this.onResize);
        this.stream?.getTracks().forEach(track => track.stop());
        this.inliner.dispose();
        this.overlay = null;
        this.surfaces = [];
    }
}
//#endregion
