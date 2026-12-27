const config = require('./config');

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

async function sendTelegramNotification(text) {
    if (!config.telegram.enabled) return;

    const { botToken: token, chatId, threadId } = config.telegram;

    if (!token || !chatId) {
        console.error('[Telegram Error] Відсутній TELEGRAM_BOT_TOKEN або TELEGRAM_CHAT_ID у .env');
        return;
    }

    const chunks = splitByBlocks(text);

    for (const chunk of chunks) {
        const payload = {
            chat_id: chatId,
            text: chunk,
            parse_mode: 'HTML',
            ...(threadId && { message_thread_id: threadId })
        };

        try {
            const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                signal: AbortSignal.timeout(config.requestTimeoutMs),
                body: JSON.stringify(payload)
            });

            if (!res.ok) {
                const err = await res.json();
                console.error('[Telegram Error]', err.description || err);
            }
        } catch (error) {
            console.error('[Telegram Error]', error.message);
        }
    }
}

function splitByBlocks(text, limit = 4000) {
    if (text.length <= limit) return [text];

    const blocks = text.split(/(?=\n---|\n\n)/);
    const chunks = [];
    let current = '';

    for (const block of blocks) {
        if ((current + block).length > limit) {
            if (current) chunks.push(current.trim());
            current = block;
        } else {
            current += block;
        }
    }

    if (current.trim()) chunks.push(current.trim());
    return chunks;
}

module.exports = {
    sendTelegramNotification,
    escapeHtml
}