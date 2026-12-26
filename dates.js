const config = require('./config');

// 1 день в мілісекундах
const DAY_MS = 24 * 60 * 60 * 1000;
// 14 днів як дефолтне значення якщо не вказані параметри дат
const DEFAULT_RANGE_DAYS = 14;

// en-CA дає формат YYYY-MM-DD з нулями — придатний для рядкового порівняння.
function formatDate(date) {
    return new Intl.DateTimeFormat('en-CA', {
        timeZone: config.timezone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).format(date);
}

// Повертає значення днів (які вказав користувач, або дата виконання коду по наступні 14 днів)
function getDates() {
    const now = new Date();

    return {
        dateStart: config.dateStart || formatDate(now),
        dateEnd: config.dateEnd || formatDate(new Date(now.getTime() + DEFAULT_RANGE_DAYS * DAY_MS)),
    };
}

module.exports = { formatDate, getDates, DEFAULT_RANGE_DAYS };