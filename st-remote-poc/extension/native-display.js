// Source-verified against SillyTavern 1.19.0 (06bde939f) messageFormatting().
// This keeps the official filter, MessageFormatter hooks, Markdown converter and
// DOMPurify pipeline, but takes placement/depth from the fresh remote snapshot.
import { converter, substituteParams, systemUserName } from '/script.js';
import { DOMPurify } from '/lib.js';
import { COMMENT_NAME_DEFAULT } from '/scripts/slash-commands.js';
import { fixMarkdown } from '/scripts/power-user.js';
import { getRegexedString } from '/scripts/extensions/regex/engine.js';
import { canUseNegativeLookbehind, escapeHtml, escapeRegex } from '/scripts/utils.js';
import { decodeStyleTags, encodeStyleTags } from '/scripts/chats.js';

export function sanitizeSnapshotHtml(mes, c, styleScope) {
    void c;
    const config = {
        RETURN_DOM: false,
        RETURN_DOM_FRAGMENT: false,
        RETURN_TRUSTED_TYPE: false,
        MESSAGE_SANITIZE: true,
        ADD_TAGS: ['custom-style'],
    };
    mes = encodeStyleTags(mes);
    mes = DOMPurify.sanitize(mes, config);
    // Use SillyTavern's CSS sanitizer but scope regular selectors to the actual
    // remote message, not the native chat container (which isn't present here).
    const prefix = typeof styleScope === 'string' && /^\d+$/.test(styleScope)
        ? `.nvui-remote-message-text:where([data-st-remote-css="${styleScope}"]) `
        : '.mes_text ';
    mes = decodeStyleTags(mes, { prefix });
    return mes;
}

export function formatSnapshotMessage(raw, message, c, styleScope) {
    let mes = String(raw ?? '');
    if (!mes) return '';
    const power = c.powerUserSettings ?? {};
    const isReasoning = false;
    const ch_name = message.name;
    const isUser = message.isUser === true;
    let isSystem = message.isSystem === true;
    const messageId = Number(message.messageId);

    if (messageId === 0 && !isSystem && !isUser && !isReasoning) {
        mes = substituteParams(mes, undefined, ch_name);
    }
    if (ch_name === COMMENT_NAME_DEFAULT && isSystem && !isUser) isSystem = false;
    if (isSystem && ch_name !== systemUserName) isSystem = false;

    const replacedPromptBias = power.user_prompt_bias && substituteParams(power.user_prompt_bias);
    if (!power.show_user_prompt_bias && ch_name && !isUser && !isSystem && replacedPromptBias && mes.startsWith(replacedPromptBias)) {
        mes = mes.slice(replacedPromptBias.length);
    }

    const formatter = c.messageFormatter;
    const stage = formatter?.stage ?? { BEFORE_REGEX: 'beforeRegex', AFTER_REGEX: 'afterRegex', AFTER_MARKDOWN: 'afterMarkdown' };
    const hookCtx = { ch_name, isSystem, isUser, messageId, isReasoning };
    if (!isSystem) {
        if (formatter?.runStage) mes = formatter.runStage(stage.BEFORE_REGEX, mes, hookCtx);
        mes = getRegexedString(mes, message.placement, {
            characterOverride: ch_name,
            isMarkdown: true,
            depth: message.depth ?? undefined,
        });
        if (formatter?.runStage) mes = formatter.runStage(stage.AFTER_REGEX, mes, hookCtx);
    }

    if (power.auto_fix_generated_markdown) mes = fixMarkdown(mes, true);

    if (!isSystem && power.encode_tags) {
        mes = canUseNegativeLookbehind()
            ? mes.replaceAll('<', '&lt;').replace(new RegExp('(?<!^|\\n\\s*)>', 'g'), '&gt;')
            : mes.replaceAll('<', '&lt;').replaceAll('>', '&gt;');
    }

    const reasoning = power.reasoning ?? {};
    [reasoning.prefix, reasoning.suffix].forEach((reasoningString) => {
        if (!reasoningString || !reasoningString.trim().length) return;
        if (mes.includes(reasoningString)) mes = mes.replace(reasoningString, escapeHtml(reasoningString));
    });

    if (!isSystem) {
        if (!power.encode_tags) {
            mes = mes.replace(/<([^>]+)>/g, (_, contents) => '<' + contents.replace(/"/g, '\ufffe') + '>');
        }
        mes = mes.replace(
            /<style>[\s\S]*?<\/style>|```[\s\S]*?```|~~~[\s\S]*?~~~|``[\s\S]*?``|`[\s\S]*?`|(".*?")|(\u201C.*?\u201D)|(\u00AB.*?\u00BB)|(\u300C.*?\u300D)|(\u300E.*?\u300F)|(\uFF02.*?\uFF02)/gim,
            function (match, p1, p2, p3, p4, p5, p6) {
                if (p1) return `<q>"${p1.slice(1, -1)}"</q>`;
                if (p2) return `<q>“${p2.slice(1, -1)}”</q>`;
                if (p3) return `<q>«${p3.slice(1, -1)}»</q>`;
                if (p4) return `<q>「${p4.slice(1, -1)}」</q>`;
                if (p5) return `<q>『${p5.slice(1, -1)}』</q>`;
                if (p6) return `<q>＂${p6.slice(1, -1)}＂</q>`;
                return match;
            },
        );
        if (!power.encode_tags) mes = mes.replace(/\ufffe/g, '"');
        mes = mes.replaceAll('\\begin{align*}', '$$');
        mes = mes.replaceAll('\\end{align*}', '$$');
        mes = converter.makeHtml(mes);
        mes = mes.replace(/<code(.*)>[\s\S]*?<\/code>/g, (match) => match.replace(/\n/gm, '\u0000'));
        mes = mes.replace(/\u0000/g, '\n').trim();
        mes = mes.replace(/<code(.*)>[\s\S]*?<\/code>/g, (match) => match.replace(/&amp;/g, '&'));
        if (formatter?.runStage) mes = formatter.runStage(stage.AFTER_MARKDOWN, mes, hookCtx);
    }

    if (!power.allow_name2_display && ch_name && !isUser && !isSystem) {
        mes = mes.replace(new RegExp(`(^|\\n)${escapeRegex(ch_name)}:`, 'g'), '$1');
    }

    return sanitizeSnapshotHtml(mes, c, styleScope);
}
