const { calendar: calendarApi } = require('@googleapis/calendar');
const { JWT } = require('google-auth-library');
const config = require('./config');

const auth = new JWT({
    keyFile: config.keyFile,
    scopes: ['https://www.googleapis.com/auth/calendar'],
});
const calendar = calendarApi({ version: 'v3', auth });

async function createGoogleCalendarEvent(lessonData) {
    const googleEventResource = {
        summary: `[${lessonData.number}] ${lessonData.disciplineShortName} [${lessonData.typeStr}]`,
        description: `${lessonData.disciplineFullName}\n${lessonData.teachersNameFull}`,
        location: lessonData.classroom,
        colorId: getColorForCalendar(lessonData.type),
        start: { dateTime: `${lessonData.date}T${lessonData.timeStart}:00`, timeZone: config.timezone },
        end: { dateTime: `${lessonData.date}T${lessonData.timeEnd}:00`, timeZone: config.timezone }
    };
    const response = await calendar.events.insert({
        calendarId: config.calendarId,
        requestBody: googleEventResource
    });

    await sleep(1000);

    return response.data;
}

async function updateGoogleCalendarEvent(eventId, lessonData) {
    const googleEventResource = {
        summary: `[${lessonData.number}] ${lessonData.disciplineShortName} [${lessonData.typeStr}]`,
        description: `${lessonData.disciplineFullName}\n${lessonData.teachersNameFull}`,
        location: lessonData.classroom,
        colorId: getColorForCalendar(lessonData.type),
        start: { dateTime: `${lessonData.date}T${lessonData.timeStart}:00`, timeZone: config.timezone },
        end: { dateTime: `${lessonData.date}T${lessonData.timeEnd}:00`, timeZone: config.timezone }
    };

    const response = await calendar.events.update({
        calendarId: config.calendarId,
        eventId: eventId,
        requestBody: googleEventResource
    });

    await sleep(1000);

    return response.data;
}

async function deleteGoogleCalendarEvent(eventId) {
    try {
        await calendar.events.delete({
            calendarId: config.calendarId,
            eventId: eventId
        });
        await sleep(1000);
    } catch (error) {
        console.error(`[ERROR] Delete event [${eventId}]:`, error.message);
    }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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
            console.warn(`[WARN] Невідомий тип пари: ${type}`);
    }

    return colorId;
}

module.exports = { createGoogleCalendarEvent, updateGoogleCalendarEvent, deleteGoogleCalendarEvent };