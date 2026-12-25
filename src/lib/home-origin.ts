// Match only explicit origins. Never turn a Host or forwarded header into a
// trusted URL. Both listeners share the same cookie transport policy.
export function homeOriginFor(host: string | null): string | undefined {
  const primary = process.env.PACE_HOME_ORIGIN;
  if (!primary || !host) return;
  for (const value of [primary, process.env.PACE_TAILSCALE_ORIGIN]) {
    if (!value || !URL.canParse(value)) continue;
    const url = new URL(value);
    if (
      (url.protocol === 'http:' || url.protocol === 'https:') &&
      primary.startsWith(url.protocol + '//') &&
      url.origin === value &&
      url.host === host
    ) return value;
  }
}

export function acceptsHomeRequest(request: Request): boolean {
  const origin = homeOriginFor(request.headers.get('host'));
  return !!origin && (request.method === 'GET' || request.headers.get('origin') === origin);
}
