export const FALLBACK_CLIENT_VERSION = {
  clientVersion: 31129,
  versionString: '3.11.29',
};

export function parseVersionString(versionString) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(versionString);
  if (!match) return null;
  const [, major, minor, patch] = match.map(Number);
  if (minor > 99 || patch > 99) return null;
  const clientVersion = major * 10000 + minor * 100 + patch;
  if (!Number.isSafeInteger(clientVersion) || clientVersion <= 0) return null;
  return { clientVersion, versionString };
}

export function parseClientVersion(source) {
  const match = /\bversionString\s*=\s*['"](\d+\.\d+\.\d+)['"]/.exec(source);
  return match ? parseVersionString(match[1]) : null;
}

export function readCachedClientVersion(storage) {
  let version = { ...FALLBACK_CLIENT_VERSION };
  try {
    const sharedVersion = parseVersionString(storage?.getItem('key'));
    if (
      sharedVersion &&
      sharedVersion.clientVersion === Number(storage?.getItem('parsedKey')) &&
      sharedVersion.clientVersion >= version.clientVersion
    ) {
      return sharedVersion;
    }
    const cached = JSON.parse(storage?.getItem('agario-version') || 'null');
    const parsed = cached && parseVersionString(cached.string);
    if (
      parsed &&
      parsed.clientVersion === cached.integer &&
      parsed.clientVersion > version.clientVersion
    ) {
      version = parsed;
    }
  } catch {
    // Ignore corrupt localStorage entries.
  }
  return version;
}

export function writeCachedClientVersion(storage, version) {
  try {
    storage?.setItem('key', version.versionString);
    storage?.setItem('parsedKey', String(version.clientVersion));
    storage?.setItem(
      'agario-version',
      JSON.stringify({
        integer: version.clientVersion,
        string: version.versionString,
      }),
    );
  } catch {
    // Storage may be unavailable.
  }
}
