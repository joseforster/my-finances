# Finanças

A simple self-hosted web app that replaces a personal finance spreadsheet. Plain HTML, CSS and JavaScript, with a small Node server and no dependencies.

## Features

- Monthly expenses, income, investments and net worth
- Net worth chart with a forecast to R$ 1 million
- Emergency fund and financial independence overview
- Password login and mobile layout

## Run with Docker

1. Create a `.env` file:

   ```
   PASSWORD='your-password'
   ```

2. Start it:

   ```bash
   docker compose up -d
   ```

3. Open `http://your-server:8080`.

## Run without Docker

Requires Node 20.6 or newer.

```bash
node --env-file=.env server.js
```

## Files

| File | Purpose |
| --- | --- |
| `index.html`, `style.css`, `app.js` | The web page |
| `server.js` | Login, file serving and saving |
| `docker-compose.yml` | Docker setup |
| `data/data.json` | Your data (created automatically) |

## Notes

- **Backup:** copy `data/data.json` somewhere safe from time to time.
- **Security:** outside your home network, use HTTPS (a reverse proxy such as Caddy) or a VPN.
- Don't commit `.env` or `data/` to Git.
