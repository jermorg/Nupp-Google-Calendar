require('dotenv').config({ quiet: true });

const fs = require('fs');
const path = require('path');

// Путь до папки з данними
const DATA_DIR = path.join(__dirname, 'data');

// Стандартні значення для всіх, але їх всеодно можна змінити
const DEFAULTS = {
    INTERVAL: '60',
    REQUEST_TIMEOUT: '15',
    TELEGRAM_NOTIFY: 'false',
    APP_KEY: '434fd4g45ggf4yh5u906723dsf4',
    LOGIN_URL: 'https://api.portal.nupp.edu.ua/login',
    INFO_URL: 'https://api.portal.nupp.edu.ua/additional/user/info',
    SCHEDULE_URL: 'https://api.portal.nupp.edu.ua/time-table/student',
    KEY_FILE: path.join(DATA_DIR, 'service-account.json'),
};

// Поля в .env які обов'язкові для скрипта
const REQUIRED = ['USER_NAME', 'USER_PASSWORD', 'CALENDAR_ID'];

// Масив для обробки помилок при підключення кофігу
const errors = [];

// Функція яка читає значення в .env
function read(name) {
    const value = process.env[name];

    if (typeof value === 'string' && value.trim() !== '') {
        return value.trim();
    }

    // Якщо значення немає в .env (тобто користувач не вказав це в своєму env) то береться значення з DEFAULTS 
    return DEFAULTS[name] !== undefined ? DEFAULTS[name] : '';
}

// Читання значеня поля в .env а саме bool значень.
function readBoolean(name) {
    const value = read(name).toLowerCase();

    if (value === 'true') return true;
    if (value === 'false') return false;

    errors.push(`${name}: очікується "true" або "false", отримано "${read(name)}"`);
    return false;
}

// Читання поля INTERVAL в .env та обробка валідації
function readIntervalMinutes() {
    const raw = read('INTERVAL');
    const value = Number(raw);

    if (!Number.isInteger(value) || value <= 0) {
        errors.push(`INTERVAL: очікується ціле число хвилин > 0, отримано "${raw}"`);
        return 60;
    }

    return value;
}

// Читання додатного цілого числа із env
function readPositiveInteger(name) {
    const raw = read(name);
    const value = Number(raw);

    if (!Number.isInteger(value) || value <= 0) {
        errors.push(`${name}: очікується ціле число > 0, отримано "${raw}"`);
        return Number(DEFAULTS[name]);
    }

    return value;
}

// Читання дат 
function readDate(name) {
    const raw = read(name);
    if (!raw) return null;

    // Перевірка дати, чи вона правельно відформатована в наступному форматі зарахунок регулярних виразів: YYYY-MM-DD
    const match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(raw);

    if (!match) {
        // Якщо ні то виставляємо значення null і повідомляємо це користувачеві
        errors.push(`${name}: очікується формат YYYY-MM-DD, отримано "${raw}"`);
        return null;
    }

    // Якщо ж все таки правельно ввів користувач дату то розбиваємо на рік, місяць, день.
    const [, year, month, day] = match;

    // Підганяємо під формат iso
    const iso = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
    const parsed = new Date(`${iso}T00:00:00Z`);

    // Перевірка чи валідна взагалі дата яку ввів користувч, щоб не було, наприклад, 13 місця
    if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== iso) {
        errors.push(`${name}: неіснуюча дата "${raw}"`);
        return null;
    }

    return iso;
}

// Валідація URL і обробка помилки, якщо щось не так.
function readUrl(name) {
    const value = read(name);

    try {
        new URL(value);
    } catch {
        errors.push(`${name}: некоректний URL "${value}"`);
    }

    return value;
}



// Проходження по кожному ОБОВ'ЯЗКОВОМУ і перевірка чи він є
for (const name of REQUIRED) {
    if (!read(name)) {
        errors.push(`${name}: обов'язкова змінна, не задана`);
    }
}

// Задання констант з env
const intervalMinutes = readIntervalMinutes();
const requestTimeoutMs = readPositiveInteger('REQUEST_TIMEOUT') * 1000;
const telegramEnabled = readBoolean('TELEGRAM_NOTIFY');
const dateStart = readDate('DATE_START');
const dateEnd = readDate('DATE_END');

// Перевірка чи логічно введено час (якщо вони задані)
if (dateStart && dateEnd && dateStart > dateEnd) {
    errors.push(`DATE_START (${dateStart}) не може бути пізніше DATE_END (${dateEnd})`);
}

const telegramBotToken = read('TELEGRAM_BOT_TOKEN');
const telegramChatId = read('TELEGRAM_CHAT_ID');
const telegramThreadId = read('TELEGRAM_THREAD_ID');

if (telegramEnabled && !telegramBotToken) {
    errors.push('TELEGRAM_BOT_TOKEN: обовʼязковий, коли TELEGRAM_NOTIFY=true');
}

if (telegramEnabled && !telegramChatId) {
    errors.push('TELEGRAM_CHAT_ID: обовʼязковий, коли TELEGRAM_NOTIFY=true');
}

// Перевірка валідації ThreadId
if (telegramThreadId && !Number.isInteger(Number(telegramThreadId))) {
    errors.push(`TELEGRAM_THREAD_ID: очікується число, отримано "${telegramThreadId}"`);
}

// Перевірка файлу з google сервісним аккаунтом, а саме чи шлях до нього валідний
const keyFileValue = read('KEY_FILE');
const keyFile = path.isAbsolute(keyFileValue)
    ? keyFileValue
    : path.resolve(__dirname, keyFileValue);

if (!fs.existsSync(keyFile)) {
    errors.push(`KEY_FILE: файл не знайдено за шляхом ${keyFile}`);
}

// Якщо є хоча б одна помилка то попросить їх виправити.
if (errors.length > 0) {
    console.error('\n[CONFIG] Виправте конфігурацію у .env:');
    for (const error of errors) {
        console.error(`  - ${error}`);
    }
    console.error('');
    process.exit(1);
}

// Експорт всіх данних конфігу в код
module.exports = {
    user: {
        name: read('USER_NAME'),
        password: read('USER_PASSWORD'),
    },
    calendarId: read('CALENDAR_ID'),
    keyFile,
    intervalMinutes,
    intervalMs: intervalMinutes * 60 * 1000,
    requestTimeoutMs,
    dateStart,
    dateEnd,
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