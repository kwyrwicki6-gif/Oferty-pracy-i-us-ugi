/**
 * Oferty pracy i usługi — wersja Netlify Functions (darmowy plan, bez karty).
 *
 * Statyki z public/ serwuje CDN Netlify, a wszystkie zapytania /api/*
 * trafiają tutaj przez przekierowanie w netlify.toml
 * (/api/* -> /.netlify/functions/api/:splat). Logika API jest wspólna
 * z wersją Cloudflare Workers — reużywamy handler z worker.mjs,
 * podstawiając DATABASE_URL ze zmiennych środowiskowych Netlify.
 * Baza: Neon Postgres przez sterownik HTTP @neondatabase/serverless
 * (tak jak w worker.mjs). Connection string nigdy nie jest w kodzie.
 */
import worker, { createApp } from '../../worker.mjs';

// Po przekierowaniu z netlify.toml funkcja może widzieć ścieżkę
// /.netlify/functions/api/... zamiast oryginalnej /api/... —
// normalizujemy ją, żeby handler z worker.mjs widział te same trasy.
export function normalizeRequest(request, context) {
  const url = new URL(request.url);
  const prefix = '/.netlify/functions/api';
  if (url.pathname === prefix || url.pathname.startsWith(prefix + '/')) {
    url.pathname = '/api' + url.pathname.slice(prefix.length);
  }
  const headers = new Headers(request.headers);
  // IP klienta do rate limitu: Netlify podaje je w context.ip
  // i nagłówku x-nf-client-connection-ip.
  const ip = (context && context.ip)
    || headers.get('x-nf-client-connection-ip')
    || (headers.get('x-forwarded-for') || '').split(',')[0].trim();
  if (ip && !headers.get('x-forwarded-for')) headers.set('x-forwarded-for', ip);
  return new Request(url, {
    method: request.method,
    headers,
    body: request.method === 'GET' || request.method === 'HEAD'
      ? undefined
      : request.body,
    duplex: 'half',
  });
}

// Handler z wstrzykiwaną bazą — używany w testach (PGlite zamiast Neona).
export function createApiHandler({ query }) {
  const app = createApp({ query });
  return async (request, context) => app(normalizeRequest(request, context), {});
}

function databaseUrl() {
  // Netlify zaleca Netlify.env.get() w funkcjach; process.env zostaje
  // jako fallback (lokalne testy, inne środowiska Node).
  const fromNetlify = globalThis.Netlify?.env?.get?.('DATABASE_URL');
  return fromNetlify || process.env.DATABASE_URL || undefined;
}

// Produkcja: nowoczesna składnia Netlify Functions —
// default export (Request, context) => Response.
export default async (request, context) => {
  return worker.fetch(
    normalizeRequest(request, context),
    { DATABASE_URL: databaseUrl() },
    context,
  );
};
