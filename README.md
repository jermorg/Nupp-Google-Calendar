<h1 align="center"> NUPP Google Calendar Sync</h1>

<p align="center">
  <a href="https://hub.docker.com/r/jermorg/nupp-google-calendar">
    <img src="https://img.shields.io/docker/pulls/jermorg/nupp-google-calendar?style=for-the-badge&logo=docker" alt="Docker Pulls">
  </a>
  <a href="https://hub.docker.com/r/jermorg/nupp-google-calendar">
    <img src="https://img.shields.io/docker/v/jermorg/nupp-google-calendar?style=for-the-badge&logo=docker" alt="Docker Image Version">
  </a>
  <img src="https://img.shields.io/docker/image-size/jermorg/nupp-google-calendar?style=for-the-badge" alt="Docker Image Size">
</p>

>Автоматичний сервіс для фонової синхронізації розкладу Полтавської політехніки (НУПП) з вашим Google Календарем.

1. Створіть локальну папку `data` поруч із `docker-compose.yml` і надайте їй власника з uid `1000` (від нього запускається контейнер):
   ```bash
   mkdir -p data
   sudo chown 1000:1000 data
   ```
   > Папку потрібно створити вручну: якщо її не існує, Docker створить її від `root`, і застосунок не зможе записати туди `data.db`.
2. Покладіть файл ключів Google Service Account (`service-account.json`) у папку `./data/service-account.json`.
3. Надайте Сервісному Акаунту (його email-адресі) права на редагування у налаштуваннях вашого Google Календаря.

## Приклад docker-compose.yml
```yml
services:
  nupp-google-calendar:
    image: jermorg/nupp-google-calendar:latest
    container_name: nupp-google-calendar
    restart: unless-stopped
    environment:
      - CALENDAR_ID=google_calendar_id
      - USER_NAME=portal_login
      - USER_PASSWORD=portal_password
      - DATE_START=2026-9-1
      - DATE_END=2026-9-30
    volumes:
      - ./data:/app/data
```

> Потрібен Node.js **22.13+** (використовується вбудований модуль `node:sqlite`).

## Запуск не через docker
```bash
git clone https://github.com/jermorg/nupp-google-calendar.git
cd nupp-google-calendar
npm install
```

> ⚠️ **ВАЖЛИВО:** Обов'язково змініть поля у файлі `.env` під свої дані!

Для запуску можна використати:
```bash
node index.js
```
Або [pm2 (process manager)](https://pm2.keymetrics.io/docs/usage/quick-start/)
```bash
pm2 start index.js --name "nupp-calendar"
```
Або інші альтернативи: [forever](https://www.npmjs.com/package/forever?activeTab=readme), nohup, systemd.

<details>
<summary>Запуск на Raspberry Pi через systemd timer</summary>

Щоб не тримати Node.js у пам'яті між перевірками, запускайте скрипт із прапорцем `--once`: він виконує одну синхронізацію, закриває базу даних і завершується. Інтервал у цьому режимі задає таймер systemd, тому змінна `INTERVAL` не використовується.

`/etc/systemd/system/nupp-calendar.service`:
```ini
[Unit]
Description=NUPP Google Calendar sync
Wants=network-online.target
After=network-online.target

[Service]
Type=oneshot
User=pi
WorkingDirectory=/home/pi/nupp-google-calendar
ExecStart=/usr/bin/node index.js --once
```
> Скоригуйте `User`, `WorkingDirectory` і шлях до `node`, якщо у вас інші. `WorkingDirectory` обов'язковий, щоб `dotenv` знайшов файл `.env`.

`/etc/systemd/system/nupp-calendar.timer`:
```ini
[Unit]
Description=Запуск синхронізації NUPP Google Calendar щогодини

[Timer]
OnCalendar=hourly
Persistent=true

[Install]
WantedBy=timers.target
```

Увімкнення та перегляд логів:
```bash
sudo systemctl daemon-reload
sudo systemctl enable --now nupp-calendar.timer
journalctl -u nupp-calendar.service -f
```

</details>

## Змінні оточення
| Змінна | Обов'язкова | Дефолтне значення | Опис |
|---|:---:|:---:|---|
| **`CALENDAR_ID`** | **Так** |  | Унікальний ID вашого Google Календаря (знаходиться в налаштуваннях календаря). |
| **`USER_NAME`** | **Так** |  | Логін від порталу NUPP. |
| **`USER_PASSWORD`** | **Так** |  | Пароль від акаунта NUPP. |
| **`INTERVAL`** | Ні | `60` | Інтервал автоматичної перевірки розкладу у **хвилинах** (не використовується з `--once`). |
| **`DATE_START`** | Ні | *Поточний день* | Початкова дата для синхронізації у форматі `YYYY-MM-DD` (наприклад, `2026-09-01`). Якщо залишити порожнім: береться поточна дата. |
| **`DATE_END`** | Ні | *1 тиждень* | Кінцева дата синхронізації у форматі `YYYY-MM-DD` (наприклад, `2026-12-31`). Якщо порожньо: бере весь тиждень. |
| **`BLOCK_HIDDEN_LESSONS`** | Ні | `true` | `true`: ігнорувати та не додавати до календаря пари, які позначені як приховані/скасовані. `false`: додавати всі пари без винятку. |
| **`KEY_FILE`** | Ні | `/app/data/service-account.json` | Внутрішній шлях до файлу авторизації Google API. |
| **`TELEGRAM_NOTIFY`** | Ні | `false` | Увімкнення надсилання сповіщень про зміни в розкладі у Telegram (`true`/`false`). |
| **`TELEGRAM_BOT_TOKEN`** | Ні* | | Токен вашого Telegram-бота, отриманий від `@BotFather` (обов'язково, якщо `TELEGRAM_NOTIFY=true`). |
| **`TELEGRAM_CHAT_ID`** | Ні* | | ID чату або групи у Telegram (обов'язково, якщо `TELEGRAM_NOTIFY=true`). Для супергруп/каналів починається з `-100`. |
| **`TELEGRAM_THREAD_ID`** | Ні | | ID конкретної гілки (Topic/Thread) у супергрупі Telegram. Якщо залишити порожнім, сповіщення надсилатимуться у загальний чат. |
