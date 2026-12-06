"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.installPasswordAuth = installPasswordAuth;
const crypto_1 = __importDefault(require("crypto"));
const fs_1 = __importDefault(require("fs"));
const COOKIE_NAME = 'hiretrack_session';
const DEFAULT_SESSION_DAYS = 30;
const FAILURE_WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 8;
function sessionTtlMs() {
    const configuredDays = Number(process.env.SERVICE_TICKETS_SESSION_DAYS || DEFAULT_SESSION_DAYS);
    const days = Number.isFinite(configuredDays)
        ? Math.min(365, Math.max(1, configuredDays))
        : DEFAULT_SESSION_DAYS;
    return days * 24 * 60 * 60 * 1000;
}
function readPassword() {
    const directPassword = process.env.SERVICE_TICKETS_ACCESS_PASSWORD?.trim();
    if (directPassword)
        return directPassword;
    const passwordFile = process.env.SERVICE_TICKETS_ACCESS_PASSWORD_FILE?.trim();
    if (!passwordFile)
        return '';
    try {
        return fs_1.default.readFileSync(passwordFile, 'utf8').trim();
    }
    catch {
        return '';
    }
}
function signature(payload, password) {
    return crypto_1.default.createHmac('sha256', password).update(payload).digest('base64url');
}
function safeEqual(left, right) {
    const leftBuffer = Buffer.from(left);
    const rightBuffer = Buffer.from(right);
    return leftBuffer.length === rightBuffer.length && crypto_1.default.timingSafeEqual(leftBuffer, rightBuffer);
}
function parseCookies(req) {
    return (req.headers.cookie || '').split(';').reduce((cookies, part) => {
        const separator = part.indexOf('=');
        if (separator < 0)
            return cookies;
        const name = part.slice(0, separator).trim();
        if (!name)
            return cookies;
        try {
            cookies[name] = decodeURIComponent(part.slice(separator + 1).trim());
        }
        catch {
            // Ignore malformed cookie values instead of failing the request.
        }
        return cookies;
    }, {});
}
function hasValidSession(req, password) {
    const token = parseCookies(req)[COOKIE_NAME];
    if (!token)
        return false;
    const separator = token.indexOf('.');
    if (separator < 0)
        return false;
    const expiresAt = token.slice(0, separator);
    const suppliedSignature = token.slice(separator + 1);
    if (!/^\d+$/.test(expiresAt) || Number(expiresAt) <= Date.now())
        return false;
    return safeEqual(suppliedSignature, signature(expiresAt, password));
}
function isHttps(req) {
    return req.secure || req.get('x-forwarded-proto')?.split(',')[0].trim() === 'https';
}
function safeRedirectTarget(value, defaultTarget) {
    const target = typeof value === 'string' ? value : '';
    return target.startsWith('/') && !target.startsWith('//') && !target.startsWith('/login')
        ? target
        : defaultTarget;
}
function loginPage(basePath, errorMessage = '', redirectTarget = `${basePath}/`) {
    const error = errorMessage ? `<p class="error">${errorMessage}</p>` : '';
    const next = safeRedirectTarget(redirectTarget, `${basePath}/`).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
    return `<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Сервисные тикеты · Вход</title>
  <style>
    :root { color-scheme: light; font-family: Georgia, "Times New Roman", serif; }
    * { box-sizing: border-box; }
    body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #e9edf1; color: #17212b; }
    main { width: min(390px, calc(100vw - 32px)); background: #fff; border: 1px solid #aeb9c4; box-shadow: 0 18px 45px rgba(23,33,43,.14); }
    header { padding: 22px 24px 18px; background: #245995; color: #fff; }
    h1 { margin: 0; font-size: 22px; font-weight: 600; }
    header p { margin: 6px 0 0; color: #dbe8f7; font: 13px Arial, sans-serif; }
    form { padding: 24px; }
    label { display: block; margin-bottom: 8px; font: 600 12px Arial, sans-serif; text-transform: uppercase; letter-spacing: .06em; }
    input { width: 100%; height: 42px; padding: 0 11px; border: 1px solid #8997a5; font: 16px Arial, sans-serif; }
    input:focus { outline: 2px solid #7eb4e8; outline-offset: 1px; }
    button { width: 100%; height: 42px; margin-top: 14px; border: 0; background: #245995; color: #fff; font: 600 14px Arial, sans-serif; cursor: pointer; }
    button:hover { background: #194979; }
    .error { margin: 0 0 14px; padding: 9px 10px; background: #fae7e4; color: #932b20; font: 13px Arial, sans-serif; }
  </style>
</head>
<body>
  <main>
    <header><h1>HireTrack Service</h1><p>Введите пароль для доступа к сервисным тикетам</p></header>
    <form method="post" action="${basePath}/login">
      ${error}
      <input name="next" type="hidden" value="${next}">
      <label for="password">Пароль</label>
      <input id="password" name="password" type="password" autocomplete="current-password" required autofocus>
      <button type="submit">Войти</button>
    </form>
  </main>
</body>
</html>`;
}
function installPasswordAuth(app, basePath = '/service-tickets', aliasPaths = []) {
    const allPaths = [basePath, ...aliasPaths];
    // the prefix the visitor actually used, so login and redirects stay under /repairs or /service-tickets
    const prefixOf = (urlPath) => allPaths.find((prefix) => urlPath === prefix || urlPath.startsWith(`${prefix}/`)) || basePath;
    const password = readPassword();
    const sessionDurationMs = sessionTtlMs();
    if (!password) {
        throw new Error('SERVICE_TICKETS_ACCESS_PASSWORD or SERVICE_TICKETS_ACCESS_PASSWORD_FILE must be configured.');
    }
    const failures = new Map();
    app.get(['/login', ...allPaths.map((prefix) => `${prefix}/login`)], (req, res) => {
        const prefix = prefixOf(req.path);
        const redirectTarget = safeRedirectTarget(req.query.next, `${prefix}/`);
        if (hasValidSession(req, password))
            return res.redirect(redirectTarget);
        return res.type('html').send(loginPage(prefix, '', redirectTarget));
    });
    app.post(['/login', ...allPaths.map((prefix) => `${prefix}/login`)], (req, res) => {
        const prefix = prefixOf(req.path);
        const redirectTarget = safeRedirectTarget(req.body?.next, `${prefix}/`);
        const key = req.ip || req.socket.remoteAddress || 'unknown';
        const now = Date.now();
        if (failures.size > 2000) {
            for (const [failureKey, failure] of failures) {
                if (failure.resetAt <= now)
                    failures.delete(failureKey);
            }
            if (failures.size > 2000)
                failures.delete(failures.keys().next().value);
        }
        const record = failures.get(key);
        if (record && record.resetAt > now && record.count >= MAX_FAILURES) {
            return res.status(429).type('html').send(loginPage(prefix, 'Слишком много попыток. Повторите через 15 минут.', redirectTarget));
        }
        const suppliedPassword = typeof req.body?.password === 'string' ? req.body.password : '';
        if (!safeEqual(suppliedPassword, password)) {
            failures.set(key, record && record.resetAt > now
                ? { count: record.count + 1, resetAt: record.resetAt }
                : { count: 1, resetAt: now + FAILURE_WINDOW_MS });
            return res.status(401).type('html').send(loginPage(prefix, 'Неверный пароль.', redirectTarget));
        }
        failures.delete(key);
        const expiresAt = String(now + sessionDurationMs);
        const token = `${expiresAt}.${signature(expiresAt, password)}`;
        const secure = isHttps(req) ? '; Secure' : '';
        res.setHeader('Set-Cookie', `${COOKIE_NAME}=${token}; Path=/; Max-Age=${sessionDurationMs / 1000}; HttpOnly; SameSite=Lax${secure}`);
        return res.redirect(redirectTarget);
    });
    app.use((req, res, next) => {
        if (hasValidSession(req, password))
            return next();
        if (req.path.startsWith('/api/') || allPaths.some((prefix) => req.path.startsWith(`${prefix}/api/`))) {
            return res.status(401).json({ error: 'authentication_required' });
        }
        const prefix = prefixOf(req.path);
        return res.redirect(`${prefix}/login?next=${encodeURIComponent(`${prefix}/`)}`);
    });
}
