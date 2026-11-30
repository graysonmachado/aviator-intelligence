export function getTrustedAllowedHosts(
  env: Record<string, string | undefined> = process.env
): string[] {
  const hosts = new Set<string>(['localhost', '127.0.0.1']);

  const addHost = (raw: string | undefined) => {
    if (!raw) return;
    const trimmed = raw.trim().toLowerCase();
    if (!trimmed) return;
    try {
      const parsed = trimmed.includes('://')
        ? new URL(trimmed).hostname
        : trimmed.split('/')[0].split(':')[0];
      if (parsed && /^[a-z0-9.-]+$/.test(parsed)) {
        hosts.add(parsed);
        if (parsed.startsWith('ais-dev-')) {
          hosts.add(`ais-pre-${parsed.slice('ais-dev-'.length)}`);
        } else if (parsed.startsWith('ais-pre-')) {
          hosts.add(`ais-dev-${parsed.slice('ais-pre-'.length)}`);
        }
      }
    } catch {
      // Ignore malformed host values
    }
  };

  if (env.NG_ALLOWED_HOSTS) {
    for (const part of env.NG_ALLOWED_HOSTS.split(',')) {
      addHost(part);
    }
  }
  addHost(env.APP_URL);
  addHost(env.ALLOWED_HOSTS);

  return Array.from(hosts);
}
