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
        colorId: getColorForCalendar(lessonData.typeStr),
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
        colorId: getColorForCalendar(lessonData.typeStr),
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

function getColorForCalendar(type){
    let colorId = '1'; 
    if (type.includes('Лб')) {
        colorId = '7';
    } else if (type.includes('Лк')) {
        colorId = '5';
    } else if (type.includes('Пз')) {
        colorId = '2';
    } else if (type.includes('Дод')) {
        colorId = '8';
    } else if (type.includes('Конс') || type.includes('Екз')) {
        colorId = '4';
    } else if (type.includes('Зал')) {
        colorId = '10';
    }

    return colorId;
}

module.exports = { createGoogleCalendarEvent, updateGoogleCalendarEvent, deleteGoogleCalendarEvent };