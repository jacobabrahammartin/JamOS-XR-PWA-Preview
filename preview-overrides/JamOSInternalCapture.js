import { CrossOriginResourceInliner } from './CrossOriginResourceInliner.js';

//#region Internal JamOS frame source
// Uses the same resource inliner as the existing magnifier. No display picker.
export class JamOSInternalCapture {
    constructor(target) {
        this.target = target;
        this.canvas = document.createElement('canvas');
        this.canvas.width = target.width;
        this.canvas.height = target.height;
        this.context = this.canvas.getContext('2d', { alpha: false });
        this.inliner = new CrossOriginResourceInliner({ fetchTimeoutMs: 3000 });
        this.overlay = null;
        this.pending = false;
        this.closed = false;
        this.lastOverlay = -Infinity;
        this.lastFrame = -Infinity;
        this.frames = 0;
        this.error = null;
        this.onFrame = this.onFrame.bind(this);
    }

    async start() {
        if (!this.context || typeof this.canvas.captureStream !== 'function')
            throw new Error('Internal canvas recording is unavailable in this browser');
        await this.refreshOverlay();
        if (this.error) throw this.error;
        this.stream = this.canvas.captureStream(this.target.frameRate);
        window.addEventListener('jamos:capture-frame', this.onFrame);
        await new Promise((resolve, reject) => {
            this.resolveFirst = resolve;
            this.rejectFirst = reject;
            this.firstTimer = setTimeout(() => reject(new Error('JamOS renderer did not deliver a capture frame')), 10000);
        });
        return this.stream;
    }

    onFrame() {
        if (this.closed || this.error) return;
        const now = performance.now();
        if (now - this.lastFrame < 1000 / this.target.frameRate - 1) return;
        this.lastFrame = now;
        try {
            const ctx = this.context;
            const width = window.innerWidth, height = window.innerHeight;
            const scale = Math.min(this.canvas.width / width, this.canvas.height / height);
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.fillStyle = '#000';
            ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
            ctx.setTransform(scale, 0, 0, scale,
                (this.canvas.width - width * scale) / 2, (this.canvas.height - height * scale) / 2);
            const surfaces = [...document.querySelectorAll('canvas, video')]
                .filter(node => !node.closest('[data-jamos-capture-guide], .jamos-magnifier-root'))
                .map(node => ({ node, rect: node.getBoundingClientRect(), style: getComputedStyle(node) }))
                .filter(({ rect, style }) => rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden')
                .sort((a, b) => (parseInt(a.style.zIndex) || 0) - (parseInt(b.style.zIndex) || 0));
            for (const { node, rect, style } of surfaces) {
                if (node instanceof HTMLVideoElement && node.readyState < 2) continue;
                ctx.globalAlpha = Number(style.opacity);
                ctx.drawImage(node, rect.left, rect.top, rect.width, rect.height);
            }
            ctx.globalAlpha = 1;
            if (this.overlay) ctx.drawImage(this.overlay, 0, 0, width, height);
            // A tainted source must fail explicitly, never produce a false success.
            if (!this.frames) ctx.getImageData(0, 0, 1, 1);
            this.frames++;
            clearTimeout(this.firstTimer);
            this.resolveFirst?.();
            this.resolveFirst = null;
            if (!this.pending && now - this.lastOverlay >= 160) void this.refreshOverlay();
        } catch (error) {
            this.error = error;
            this.rejectFirst?.(error);
        }
    }

    async refreshOverlay() {
        this.pending = true;
        this.lastOverlay = performance.now();
        try {
            const width = window.innerWidth, height = window.innerHeight;
            const clone = document.body.cloneNode(true);
            await this.inliner.prepareCloneForSnapshot(document.body, clone, {
                removeSelectors: ['canvas', 'video', 'script', 'iframe', '[data-jamos-capture-guide]', '.jamos-magnifier-root'],
            });
            if (this.closed) return;
            clone.style.setProperty('background', 'transparent', 'important');
            clone.style.setProperty('margin', '0', 'important');
            clone.style.setProperty('width', width + 'px', 'important');
            clone.style.setProperty('height', height + 'px', 'important');
            const xml = new XMLSerializer().serializeToString(clone);
            const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><foreignObject width="100%" height="100%">${xml}</foreignObject></svg>`;
            const image = new Image();
            await new Promise((resolve, reject) => {
                image.onload = resolve;
                image.onerror = () => reject(new Error('JamOS interface capture could not be rendered'));
                image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
            });
            if (!this.closed) this.overlay = image;
        } catch (error) {
            this.error = error;
        } finally {
            this.pending = false;
        }
    }

    dispose() {
        this.closed = true;
        clearTimeout(this.firstTimer);
        window.removeEventListener('jamos:capture-frame', this.onFrame);
        this.stream?.getTracks().forEach(track => track.stop());
        this.inliner.dispose();
        this.overlay = null;
    }
}
//#endregion
