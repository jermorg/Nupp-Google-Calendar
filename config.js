require('dotenv').config({ quiet: true });

const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, 'data');

// Дефолти повторюють .env.example — тримайте їх синхронними.
const DEFAULTS = {
    INTERVAL: '60',
    BLOCK_HIDDEN_LESSONS: 'true',
    TELEGRAM_NOTIFY: 'false',
    APP_KEY: '434fd4g45ggf4yh5u906723dsf4',
    LOGIN_URL: 'https://api.portal.nupp.edu.ua/login',
    INFO_URL: 'https://api.portal.nupp.edu.ua/additional/user/info',
    SCHEDULE_URL: 'https://api.portal.nupp.edu.ua/time-table/student',
    KEY_FILE: path.join(DATA_DIR, 'service-account.json'),
};

const REQUIRED = ['USER_NAME', 'USER_PASSWORD', 'CALENDAR_ID'];

const errors = [];

function read(name) {
    const value = process.env[name];

    if (typeof value === 'string' && value.trim() !== '') {
        return value.trim();
    }

    return DEFAULTS[name] !== undefined ? DEFAULTS[name] : '';
}

function readBoolean(name) {
    const value = read(name).toLowerCase();

    if (value === 'true') return true;
    if (value === 'false') return false;

    errors.push(`${name}: очікується "true" або "false", отримано "${read(name)}"`);
    return false;
}

function readIntervalMinutes() {
    const raw = read('INTERVAL');
    const value = Number(raw);

    if (!Number.isInteger(value) || value <= 0) {
        errors.push(`INTERVAL: очікується ціле число хвилин > 0, отримано "${raw}"`);
        return 60;
    }

    return value;
}

function readDate(name) {
    const raw = read(name);
    if (!raw) return null;

    const match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(raw);
    if (!match) {
        errors.push(`${name}: очікується формат YYYY-MM-DD, отримано "${raw}"`);
        return null;
    }

    const [, year, month, day] = match;
    const iso = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
    const parsed = new Date(`${iso}T00:00:00Z`);

    if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== iso) {
        errors.push(`${name}: неіснуюча дата "${raw}"`);
        return null;
    }

    return iso;
}

function readUrl(name) {
    const value = read(name);

    try {
        new URL(value);
    } catch {
        errors.push(`${name}: некоректний URL "${value}"`);
    }

    return value;
}

for (const name of REQUIRED) {
    if (!read(name)) {
        errors.push(`${name}: обов'язкова змінна, не задана`);
    }
}

const intervalMinutes = readIntervalMinutes();
const blockHiddenLessons = readBoolean('BLOCK_HIDDEN_LESSONS');
const telegramEnabled = readBoolean('TELEGRAM_NOTIFY');
const dateStart = readDate('DATE_START');
const dateEnd = readDate('DATE_END');

if (dateStart && dateEnd && dateStart > dateEnd) {
    errors.push(`DATE_START (${dateStart}) не може бути пізніше DATE_END (${dateEnd})`);
}

const telegramBotToken = read('TELEGRAM_BOT_TOKEN');
const telegramChatId = read('TELEGRAM_CHAT_ID');
const telegramThreadId = read('TELEGRAM_THREAD_ID');

if (telegramEnabled && !telegramBotToken) {
    errors.push('TELEGRAM_BOT_TOKEN: обовʼязковий, коли TELEGRAM_NOTIFY=true');
}

if (telegramEnabled && !telegramChatId) {
    errors.push('TELEGRAM_CHAT_ID: обовʼязковий, коли TELEGRAM_NOTIFY=true');
}

if (telegramThreadId && !Number.isInteger(Number(telegramThreadId))) {
    errors.push(`TELEGRAM_THREAD_ID: очікується число, отримано "${telegramThreadId}"`);
}

const keyFileValue = read('KEY_FILE');
const keyFile = path.isAbsolute(keyFileValue)
    ? keyFileValue
    : path.resolve(__dirname, keyFileValue);

if (!fs.existsSync(keyFile)) {
    errors.push(`KEY_FILE: файл не знайдено за шляхом ${keyFile}`);
}

if (errors.length > 0) {
    console.error('\n[CONFIG] Виправте конфігурацію у .env:');
    for (const error of errors) {
        console.error(`  - ${error}`);
    }
    console.error('');
    process.exit(1);
}

module.exports = {
    user: {
        name: read('USER_NAME'),
        password: read('USER_PASSWORD'),
    },
    calendarId: read('CALENDAR_ID'),
    keyFile,
    intervalMinutes,
    intervalMs: intervalMinutes * 60 * 1000,
    dateStart,
    dateEnd,
    blockHiddenLessons,
    telegram: {
        enabled: telegramEnabled,
        botToken: telegramBotToken,
        chatId: telegramChatId,
        threadId: telegramThreadId ? Number(telegramThreadId) : null,
    },
    appKey: read('APP_KEY'),
    urls: {
        login: readUrl('LOGIN_URL'),
        info: readUrl('INFO_URL'),
        schedule: readUrl('SCHEDULE_URL'),
    },
    timezone: read('TZ') || 'Europe/Kyiv',
};
