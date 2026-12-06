import cors from 'cors';
import express from 'express';
import fs from 'fs';
import { ticketsRouter } from './routes/tickets';
import {
  renderBitrixTicketsAppShell,
  renderFrontendBuildMissingPage,
  resolveTicketsFrontendDistPath,
  resolveTicketsFrontendIndexPath,
} from './services/bitrix-ticket-app';
import { installPasswordAuth } from './services/password-auth';

export function createApp() {
  const app = express();
  app.set('trust proxy', 'loopback');
  const configuredBasePath = process.env.SERVICE_TICKETS_BASE_PATH || '/service-tickets';
  const normalizePath = (value: string) => `/${value.replace(/^\/+|\/+$/g, '')}`;
  const basePath = normalizePath(configuredBasePath);
  // Extra URL prefixes that serve the same app (e.g. /repairs next to /service-tickets). The old prefix keeps working.
  const defaultAliases = basePath === '/service-tickets' ? '/repairs' : basePath === '/service-tickets-test' ? '/repairs-test' : '';
  const aliasPaths = (process.env.SERVICE_TICKETS_ALIAS_PATHS ?? defaultAliases)
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
    .map(normalizePath)
    .filter((item) => item !== basePath);
  const allPaths = [basePath, ...aliasPaths];
  const frontendDistPath = resolveTicketsFrontendDistPath();
  const frontendIndexPath = resolveTicketsFrontendIndexPath();
  const hasFrontendBuild = fs.existsSync(frontendIndexPath);

  app.use(cors());
  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: false, limit: '16kb' }));

  app.get('/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'hiretrack-service-tickets',
      mode: process.env.SERVICE_TICKETS_MODE || 'production',
      timestamp: new Date().toISOString(),
    });
  });

  installPasswordAuth(app, basePath, aliasPaths);

  app.use('/api/tickets', ticketsRouter);
  for (const prefix of allPaths) app.use(`${prefix}/api/tickets`, ticketsRouter);

  app.all(['/bitrix/tickets/app', '/bitrix/tickets/install'], (_req, res) => {
    const uiPath = '/bitrix/tickets/ui/';
    res.type('html').send(renderBitrixTicketsAppShell({ uiPath }));
  });

  app.get(/^\/bitrix\/tickets\/ui$/, (_req, res) => {
    res.redirect(`${basePath}/`);
  });

  for (const prefix of allPaths) {
    app.get(prefix, (req, res, next) => {
      // express matches "/repairs/" here too (non-strict routing): only bare "/repairs" needs the redirect
      if (req.path.endsWith('/')) return next();
      return res.redirect(`${prefix}/`);
    });
  }

  if (hasFrontendBuild) {
    app.get(['/', ...allPaths.map((prefix) => `${prefix}/`), '/bitrix/tickets/ui/'], (_req, res) => {
      res.sendFile(frontendIndexPath);
    });

    app.use(
      express.static(frontendDistPath, {
        index: false,
        redirect: false,
      }),
    );

    for (const prefix of allPaths) {
      app.use(
        prefix,
        express.static(frontendDistPath, {
          index: false,
          redirect: false,
        }),
      );
    }

    app.use(
      '/bitrix/tickets/ui',
      express.static(frontendDistPath, {
        index: false,
        redirect: false,
      }),
    );

    app.get([...allPaths.map((prefix) => `${prefix}/*`), '/bitrix/tickets/ui/*'], (_req, res) => {
      res.sendFile(frontendIndexPath);
    });
  } else {
    app.get(['/', ...allPaths.flatMap((prefix) => [`${prefix}/`, `${prefix}/*`]), '/bitrix/tickets/ui/', '/bitrix/tickets/ui/*'], (_req, res) => {
      res.type('html').send(renderFrontendBuildMissingPage());
    });
  }

  return app;
}
