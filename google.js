const crypto = require('node:crypto');
const fs = require('node:fs');
const config = require('./config');

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const CALENDAR_API_URL = 'https://www.googleapis.com/calendar/v3';
const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar';

let cachedToken = null;
let cachedTokenExpiresAt = 0;
let serviceAccount = null;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function getServiceAccount() {
    if (!serviceAccount) {
        const raw = fs.readFileSync(config.keyFile, 'utf8');

        let credentials;
        try {
            credentials = JSON.parse(raw);
        } catch {
            throw new Error(`Некоректний JSON у файлі ключа: ${config.keyFile}`);
        }

        if (!credentials.client_email || !credentials.private_key) {
            throw new Error(`У файлі ключа відсутні client_email або private_key: ${config.keyFile}`);
        }

        serviceAccount = credentials;
    }

    return serviceAccount;
}

function createJwtAssertion(credentials) {
    const now = Math.floor(Date.now() / 1000);

    const header = Buffer.from(JSON.stringify({
        alg: 'RS256',
        typ: 'JWT'
    })).toString('base64url');

    const payload = Buffer.from(JSON.stringify({
        iss: credentials.client_email,
        scope: CALENDAR_SCOPE,
        aud: TOKEN_URL,
        iat: now,
        exp: now + 3600
    })).toString('base64url');

    const signingInput = `${header}.${payload}`;
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(signingInput);
    signer.end();

    const signature = signer.sign(credentials.private_key).toString('base64url');

    return `${signingInput}.${signature}`;
}

async function getAccessToken() {
    if (cachedToken && Date.now() < cachedTokenExpiresAt - 60_000) {
        return cachedToken;
    }

    const credentials = getServiceAccount();
    const assertion = createJwtAssertion(credentials);

    const response = await fetch(TOKEN_URL, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/x-www-form-urlencoded'
        },
        body: new URLSearchParams({
            grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
            assertion
        }),
        signal: AbortSignal.timeout(config.requestTimeoutMs)
    });

    if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Помилка авторизації Google (${response.status}): ${errorText}`);
    }

    const data = await response.json();

    if (!data.access_token) {
        throw new Error('Google не повернув access_token');
    }

    cachedToken = data.access_token;
    cachedTokenExpiresAt = Date.now() + (Number(data.expires_in) || 3600) * 1000;

    return cachedToken;
}

async function calendarRequest(method, eventPath, body, retryOnUnauthorized = true) {
    const token = await getAccessToken();
    const url = `${CALENDAR_API_URL}/calendars/${encodeURIComponent(config.calendarId)}/events${eventPath}`;

    const response = await fetch(url, {
        method,
        headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json',
            'Accept': 'application/json'
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(config.requestTimeoutMs)
    });

    if (response.status === 401 && retryOnUnauthorized) {
        cachedToken = null;
        cachedTokenExpiresAt = 0;
        return calendarRequest(method, eventPath, body, false);
    }

    if (!response.ok) {
        const errorText = await response.text();
        let message = errorText;

        try {
            const parsed = JSON.parse(errorText);
            if (parsed.error && parsed.error.message) message = parsed.error.message;
        } catch {
            // Залишаємо сирий текст помилки.
        }

        const error = new Error(`Google Calendar API (${response.status}): ${message}`);
        error.status = response.status;
        throw error;
    }

    if (response.status === 204) return null;

    const text = await response.text();
    return text ? JSON.parse(text) : null;
}

function buildEventResource(lessonData) {
    return {
        summary: `[${lessonData.number}] ${lessonData.disciplineShortName} [${lessonData.typeStr}]`,
        description: `${lessonData.disciplineFullName}\n${lessonData.teachersNameFull}`,
        location: lessonData.classroom,
        colorId: getColorForCalendar(lessonData.type),
        start: { dateTime: `${lessonData.date}T${lessonData.timeStart}:00`, timeZone: config.timezone },
        end: { dateTime: `${lessonData.date}T${lessonData.timeEnd}:00`, timeZone: config.timezone }
    };
}

async function createGoogleCalendarEvent(lessonData) {
    const data = await calendarRequest('POST', '', buildEventResource(lessonData));

    await sleep(1000);

    return data;
}

async function updateGoogleCalendarEvent(eventId, lessonData) {
    const data = await calendarRequest(
        'PATCH',
        `/${encodeURIComponent(eventId)}`,
        buildEventResource(lessonData)
    );

    await sleep(1000);

    return data;
}

async function deleteGoogleCalendarEvent(eventId) {
    try {
        await calendarRequest('DELETE', `/${encodeURIComponent(eventId)}`);
        await sleep(1000);
    } catch (error) {
        if (error.status === 404 || error.status === 410) return;
        console.error(`[ERROR] Delete event [${eventId}]:`, error.message);
    }
}

function getColorForCalendar(type) {
    let colorId = '1';

    switch (Number(type)) {
        case 4:  // Лб
            colorId = '7';
            break;
        case 1:  // Лк
            colorId = '5';
            break;
        case 2:  // Пз
            colorId = '2';
            break;
        case 13: // Дод
            colorId = '8';
            break;
        case 20: // КонсЕкз
        case 5:  // Екзамен
            colorId = '4';
            break;
        case 6:  // Зал
            colorId = '10';
            break;
        default:
            // Додам перевірку, якщо такого типу пари не було, щоб в консолі можна було глянути на це
            console.warn(`[WARN] Невідомий тип пари: ${type}`);
    }

    return colorId;
}

module.exports = { createGoogleCalendarEvent, updateGoogleCalendarEvent, deleteGoogleCalendarEvent };