// Display-only helpers. Raw chat text enters only the official formatter callback
// and is never stored in cache signatures or rendered by the fallback as HTML.

export function digest(value) {
    const text = typeof value === 'string' ? value : JSON.stringify(value);
    let h1 = 0xdeadbeef;
    let h2 = 0x41c6ce57;
    for (let i = 0; i < text.length; i++) {
        const code = text.charCodeAt(i);
        h1 = Math.imul(h1 ^ code, 2654435761);
        h2 = Math.imul(h2 ^ code, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
}

export const DISPLAY_BLOCKED_TEXT = '这条消息暂时无法安全显示。';

/**
 * Convert one remote message through SillyTavern's display pipeline.
 * If the full formatter fails, apply its display filter alone and render that
 * result as text. If even filtering fails, keep a neutral per-message notice
 * rather than exposing raw content.
 */
export function renderDisplayMessage(raw, message, { format, filterOnly }) {
    try {
        const html = format(
            raw,
            message.name,
            message.isSystem,
            message.isUser,
            message.messageId,
            {},
            false,
        );
        if (typeof html !== 'string') throw new Error('DISPLAY_INVALID');
        return { mode: 'html', html, degraded: false, blocked: false };
    } catch {
        try {
            const filtered = filterOnly(raw, message);
            if (typeof filtered !== 'string') throw new Error('DISPLAY_FILTER_INVALID');
            return { mode: 'text', text: filtered.trim(), degraded: true, blocked: false };
        } catch {
            return { mode: 'text', text: DISPLAY_BLOCKED_TEXT, degraded: true, blocked: true };
        }
    }
}

export function displaySignature(raw, message, generation) {
    return digest([
        raw,
        message.name ?? '',
        !!message.isUser,
        !!message.isSystem,
        message.swipe ?? 0,
        message.messageId,
        generation,
    ]);
}
