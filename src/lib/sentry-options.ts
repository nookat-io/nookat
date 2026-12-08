export function sentryDsn(): string {
  return import.meta.env.VITE_SENTRY_DSN || '';
}

export function sentryOptions() {
  return {
    dsn: sentryDsn(),
    release: import.meta.env.VITE_APP_VERSION,
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpBodies: [],
    },
  };
}
