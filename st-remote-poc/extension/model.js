export const sameChat = (a, b) => !!a && !!b && a.chat === b.chat && a.avatar === b.avatar;
export function parseSnapshot(data) {
    if (!Array.isArray(data) || !data.length || !data[0] || typeof data[0] !== 'object' || typeof data[0].mes === 'string') throw new Error('SNAPSHOT_UNAVAILABLE');
    return data.slice(1).filter(m => m && typeof m.mes === 'string');
}
const tags = /<bbi_image\b[^>]*>[\s\S]*?<\/bbi_image\s*>/gi;
export const cleanText = (s) => s.replace(tags, '').trim();
export function imagePaths(message, origin) {
    const bucket = message.extra?.bbiImage?.[String(message.swipe_id ?? 0)];
    if (!bucket || typeof bucket !== 'object') return [];
    const currentTags = new Set(message.mes.match(tags) ?? []);
    const found = new Map();
    for (const entries of Object.values(bucket)) {
        if (!Array.isArray(entries)) continue;
        for (const e of entries) {
            if (!e || e.status !== 'ready' || typeof e.path !== 'string' || !currentTags.has(e.prompt)) continue;
            if (!/^\/?user\/(images|files)\//.test(e.path)) continue;
            let url;
            try { url = new URL(e.path.startsWith('/') ? e.path : '/' + e.path, origin); } catch { continue; }
            if (url.origin !== origin || !/^\/user\/(images|files)\/.+\.(png|jpe?g|webp|gif|avif)$/i.test(url.pathname)) continue;
            const key = e.slotSeq ?? 0;
            const t = Number(e.createdAt) || 0;
            if (!found.has(key) || found.get(key).time <= t) found.set(key, { path: url.pathname, time: t });
        }
    }
    return [...found.values()].map(v => v.path);
}
export function hasNewReply(before, after) {
    return after.length >= before.length + 2 &&
        before.every((item, i) => !!after[i] && item.is_user === after[i].is_user &&
            (item.swipe_id ?? 0) === (after[i].swipe_id ?? 0) && cleanText(item.mes) === cleanText(after[i].mes)) &&
        after[before.length]?.is_user === true &&
        after.slice(before.length + 1).some(m => !m.is_user && !m.is_system && !!cleanText(m.mes));
}
