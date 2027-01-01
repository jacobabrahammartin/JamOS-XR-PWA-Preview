import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.argv[2] ?? 'source';
const replace = (file, before, after) => {
    const path = join(root, file);
    const original = readFileSync(path, 'utf8');
    const count = original.split(before).length - 1;
    if (count !== 1) throw new Error(`${file}: expected one anchor, found ${count}`);
    writeFileSync(path, original.replace(before, after));
};

replace('site/src/XRSemanticBridge.js',
    'if (event.action === "hover-start" || event.action === "activate") {',
    'if (["hover-start", "hover-end", "activate"].includes(event.action)) {');
replace('site/src/XRSemanticBridge.js',
    '                            action: event.action,\n                            target,',
    '                            action: event.action,\n                            sourceId: event.sourceId,\n                            targetId: event.targetId,\n                            target,');

replace('site/src/xr/voice/XRVoiceSessionCoordinator.js',
    "    lastAccessibilityFocus = null;\n    visibilityState = 'visible';",
    "    lastAccessibilityFocus = null;\n    semanticFocusBySource = new Map();\n    visibilityState = 'visible';");
replace('site/src/xr/voice/XRVoiceSessionCoordinator.js',
    "        this.lastAccessibilityFocus = null;\n        void Promise.resolve()",
    "        this.lastAccessibilityFocus = null;\n        this.semanticFocusBySource.clear();\n        void Promise.resolve()");
replace('site/src/xr/voice/XRVoiceSessionCoordinator.js',
    "        this.outputTransport.stop('xr-session:' + reason);",
    "        this.outputTransport.stop('xr-session:' + reason);\n        this.semanticFocusBySource.clear();");
replace('site/src/xr/voice/XRVoiceSessionCoordinator.js',
    "        if (!this.accessibilityActive)\n            this.outputTransport.stop({ owner: 'accessibility', reason: 'accessibility:' + reason });",
    "        if (!this.accessibilityActive) {\n            this.semanticFocusBySource.clear();\n            this.lastAccessibilityFocusKey = '';\n            this.outputTransport.stop({ owner: 'accessibility', reason: 'accessibility:' + reason });\n        }");
replace('site/src/xr/voice/XRVoiceSessionCoordinator.js',
    "        if (!this.voiceAssistanceEnabled)\n            this.outputTransport.stop({ owner: 'accessibility', reason: 'voice-assistance:' + reason });",
    "        if (!this.voiceAssistanceEnabled) {\n            this.semanticFocusBySource.clear();\n            this.lastAccessibilityFocusKey = '';\n            this.outputTransport.stop({ owner: 'accessibility', reason: 'voice-assistance:' + reason });\n        }");
replace('site/src/xr/voice/XRVoiceSessionCoordinator.js',
    "        const key = title + '|' + body;",
    "        // Spotlight and direct rays can report one card with different\n        // descriptions. The label owns its spoken focus until pointer leave.\n        const key = title.toLocaleLowerCase();");
replace('site/src/xr/voice/XRVoiceSessionCoordinator.js',
    "        if (action !== 'hover-start' && action !== 'activate')\n            return false;\n        const semantic = resolveSemanticDetail(detail);\n        if (!semantic.label || semantic.type === 'spatial-card' || semantic.type === 'generated-section-hit-plane')\n            return false;\n        const label = action === 'activate' ? `Selected ${semantic.label}` : semantic.label;",
    "        if (!['hover-start', 'hover-end', 'activate'].includes(action))\n            return false;\n        const source = String(detail.sourceId ?? 'xr-pointer');\n        const targetId = String(detail.targetId ?? detail.target?.id ?? '');\n        if (action === 'hover-end') {\n            if (this.semanticFocusBySource.get(source) === targetId) {\n                this.semanticFocusBySource.delete(source);\n                this.lastAccessibilityFocusKey = '';\n            }\n            return false;\n        }\n        const semantic = resolveSemanticDetail(detail);\n        if (!semantic.label || semantic.type === 'generated-section-hit-plane')\n            return false;\n        if (action === 'hover-start') {\n            if (this.semanticFocusBySource.get(source) === targetId) return false;\n            this.semanticFocusBySource.set(source, targetId);\n        }\n        const label = action === 'activate' ? `Selected ${semantic.label}` : semantic.label;");
replace('site/src/xr/voice/XRLocalVoiceOutputTransport.js',
    "        this.setState(this.muted ? 'muted' : 'idle');\n        return true;\n    }\n\n    startNextItem()",
    "        if (reason !== 'superseded' && !this.queue.length)\n            this.setState(this.muted ? 'muted' : 'idle');\n        return true;\n    }\n\n    startNextItem()");
replace('site/src/main.js',
    "            music.setSpeechDucked(snapshot?.output?.state === 'speaking', 'xr-native');",
    "            // Voice starts first; the independent music bus ducks throughout\n            // preparation, playback and pause, including queued announcements.\n            try {\n                music.setSpeechDucked(['starting', 'speaking', 'paused'].includes(snapshot?.output?.state)\n                    || Number(snapshot?.output?.queueLength ?? 0) > 0, 'xr-native');\n            } catch (error) {\n                console.warn('[JamOS XR] Music duck unavailable; voice remains active', error);\n            }");
replace('site/src/main.js',
    "        this.bootTone.volume = finalVol;\n        this.bootMusic.volume = finalVol * this.bootFadeScalar;",
    "        this.bootTone.volume = baseVol;\n        this.bootMusic.volume = finalVol * this.bootFadeScalar;");

console.log('Applied isolated XR accessibility hover and voice priority pass.');
