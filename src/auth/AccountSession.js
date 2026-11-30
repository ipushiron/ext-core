const DEFAULT_TOKEN_LIFETIME_MS = 60 * 60 * 1000;

function credentials(token, deadlines, now) {
  if (typeof token !== 'string' || !token) return null;
  const finiteDeadlines = deadlines.filter(Number.isFinite);
  const expiresAt = finiteDeadlines.length
    ? Math.min(...finiteDeadlines)
    : now + DEFAULT_TOKEN_LIFETIME_MS;
  return expiresAt > now ? { token, expiresAt } : null;
}

function secondsDeadline(seconds, now) {
  if (seconds === undefined || seconds === null || seconds === '') return NaN;
  const value = Number(seconds);
  return Number.isFinite(value) ? now + value * 1000 : NaN;
}

function jwtExpiry(token) {
  try {
    const payload = token.split('.')[1];
    if (!payload || !/^[A-Za-z0-9_-]+$/.test(payload)) return NaN;
    const base64 = payload
      .replace(/-/g, '+')
      .replace(/_/g, '/')
      .padEnd(Math.ceil(payload.length / 4) * 4, '=');
    const { exp } = JSON.parse(globalThis.atob(base64));
    return typeof exp === 'number' && Number.isFinite(exp) ? exp * 1000 : NaN;
  } catch {
    return NaN;
  }
}

export function credentialsFromFacebook(response, now = Date.now()) {
  const auth = response?.authResponse || response;
  return credentials(auth?.accessToken, [secondsDeadline(auth?.expiresIn, now)], now);
}

export function credentialsFromGoogle(response, now = Date.now()) {
  return credentials(
    response?.id_token,
    [
      response?.expires_at === undefined || response?.expires_at === null
        ? NaN
        : Number(response.expires_at),
      secondsDeadline(response?.expires_in, now),
      jwtExpiry(response?.id_token || ''),
    ],
    now,
  );
}

export class AccountSession {
  constructor({
    provider,
    realm,
    now = Date.now,
    refresh = null,
    refreshSkewMs = 60_000,
  }) {
    if (typeof now !== 'function') throw new TypeError('A clock function is required.');
    if (!Number.isFinite(refreshSkewMs) || refreshSkewMs < 0) {
      throw new RangeError('Invalid refresh margin.');
    }
    this.provider = provider;
    this.realm = realm;
    this.now = now;
    this.refreshSkewMs = refreshSkewMs;
    this.epoch = 0;
    this.token = null;
    this.expiresAt = null;
    this.needsRefresh = false;
    this.refreshPromise = null;
    this.setRefresh(refresh);
  }

  setRefresh(refresh) {
    if (refresh !== null && typeof refresh !== 'function') {
      throw new TypeError('Invalid refresh callback.');
    }
    this.refresh = refresh;
  }

  update(value) {
    if (
      !value ||
      typeof value.token !== 'string' ||
      !value.token ||
      !Number.isFinite(value.expiresAt) ||
      value.expiresAt <= this.now()
    ) {
      return false;
    }
    this.epoch++;
    this.token = value.token;
    this.expiresAt = value.expiresAt;
    this.needsRefresh = false;
    this.refreshPromise = null;
    return true;
  }

  clear() {
    this.epoch++;
    this.token = null;
    this.expiresAt = null;
    this.needsRefresh = false;
    this.refreshPromise = null;
  }

  invalidate() {
    this.epoch++;
    this.needsRefresh = true;
    this.refreshPromise = null;
  }

  usableCredentials() {
    return this.token && !this.needsRefresh && this.expiresAt > this.now()
      ? { token: this.token, realm: this.realm, expiresAt: this.expiresAt }
      : null;
  }

  isCurrent(value) {
    return Boolean(
      value &&
        !this.needsRefresh &&
        this.expiresAt > this.now() &&
        value.token === this.token &&
        value.realm === this.realm &&
        value.expiresAt === this.expiresAt,
    );
  }

  async getValidCredentials({ forceRefresh = false } = {}) {
    if (this.refreshPromise) return this.refreshPromise;
    if (!this.token && !this.needsRefresh && !forceRefresh) return null;
    const usable = this.usableCredentials();
    if (
      !forceRefresh &&
      usable &&
      usable.expiresAt - this.now() > this.refreshSkewMs
    ) {
      return usable;
    }
    if (!this.refresh) return !forceRefresh ? usable : null;
    const epoch = this.epoch;
    const allowFallback = !forceRefresh && !this.needsRefresh;
    const refresh = this.refresh;
    const request = Promise.resolve()
      .then(() => (this.epoch === epoch ? refresh() : null))
      .then((value) => {
        if (this.epoch !== epoch) return this.usableCredentials();
        if (value === null) {
          this.clear();
          return null;
        }
        if (!this.update(value)) return null;
        return this.usableCredentials();
      })
      .catch(() =>
        this.epoch !== epoch || allowFallback ? this.usableCredentials() : null,
      )
      .finally(() => {
        if (this.refreshPromise === request) this.refreshPromise = null;
      });
    this.refreshPromise = request;
    return request;
  }

  snapshot() {
    return Object.freeze({
      provider: this.provider,
      realm: this.realm,
      hasToken: Boolean(this.token),
      expiresAt: this.expiresAt,
      expired: Boolean(this.token && this.expiresAt <= this.now()),
      needsRefresh: this.needsRefresh,
      refreshing: this.refreshPromise !== null,
    });
  }
}

export default AccountSession;
