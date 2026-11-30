import {
  parseClientVersion,
  parseVersionString,
  readCachedClientVersion,
  writeCachedClientVersion,
} from './client-version.js';
import { encodeBouncerRequest } from './protobuf.js';

export const MASTER_URL = 'https://webbouncer-live-v8-0.agario.miniclippt.com';
export const SUPPORT_PROTO_VERSION = '15.0.3';
export const FALLBACK_CONFIG_ID = '10869';
export const CONFIG_VERSION = 'v15';
export const GAME_SCRIPT_URL = 'https://agar.io/mc/agario.js';
export const CONFIG_BASE_URL = 'https://configs-web.agario.miniclippt.com/live/';
export const CONFIG_FALLBACK_URL =
  'https://gameconfiguration.pages.dev/GameConfiguration.json';

export function parseConfigurationId(value) {
  const text = String(value ?? '').replace(/<[^>]*>/g, '').trim();
  if (!/^\d+$/.test(text)) return null;
  const number = Number(text);
  return Number.isSafeInteger(number) && number > 0 ? String(number) : null;
}

export function readCachedConfigurationId(storage) {
  try {
    return (
      parseConfigurationId(storage?.getItem('configID')) ||
      parseConfigurationId(storage?.getItem('getLatestID')) ||
      FALLBACK_CONFIG_ID
    );
  } catch {
    return FALLBACK_CONFIG_ID;
  }
}

export function getConfigurationURL(configId) {
  const validId = parseConfigurationId(configId);
  if (!validId) throw new Error('Invalid Agar configuration ID.');
  return `${CONFIG_BASE_URL}${CONFIG_VERSION}/${validId}/GameConfiguration.json`;
}

export class MasterClient {
  constructor({
    fetch: fetchRequest = globalThis.fetch?.bind(globalThis),
    storage = globalThis.localStorage,
    onVersionChange = () => {},
    onConfiguration = () => {},
    onWarning = (error) => console.warn('[Master]', error.message),
    timeoutMs = 15000,
  } = {}) {
    this.fetch = fetchRequest;
    this.storage = storage;
    this.onVersionChange = onVersionChange;
    this.onConfiguration = onConfiguration;
    this.onWarning = onWarning;
    this.timeoutMs = timeoutMs;
    this.version = readCachedClientVersion(storage);
    this.configId = readCachedConfigurationId(storage);
    this.gameConfiguration = null;
    this.gameConfig = {};
    this.friends = [''];
    this.ready = null;
  }

  initialize() {
    if (!this.ready) {
      this.ready = Promise.all([
        this.refreshClientVersion(),
        this.refreshGameConfiguration(),
      ]).then(() => this);
    }
    return this.ready;
  }

  async request(url, { responseType = 'json', ...options } = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await this.fetch(url, {
        cache: 'no-store',
        ...options,
        signal: controller.signal,
      });
      if (!response.ok) {
        throw new Error(`Agar request failed (${response.status}): ${url}`);
      }
      return await response[responseType]();
    } finally {
      clearTimeout(timer);
    }
  }

  setClientVersion(versionString) {
    const version =
      typeof versionString === 'object'
        ? parseVersionString(versionString?.versionString)
        : parseVersionString(versionString);
    if (!version) return false;
    const previous = this.version;
    this.version = version;
    writeCachedClientVersion(this.storage, version);
    if (
      version.clientVersion !== previous.clientVersion ||
      version.versionString !== previous.versionString
    ) {
      this.onVersionChange(version, previous);
    }
    return true;
  }

  async refreshClientVersion() {
    try {
      const source = await this.request(GAME_SCRIPT_URL, { responseType: 'text' });
      const version = parseClientVersion(source);
      if (!version) {
        throw new Error('Agar client version was not found in mc/agario.js.');
      }
      this.setClientVersion(version);
    } catch (error) {
      this.onWarning(error);
    }
    return this.version;
  }

  async refreshGameConfiguration(configId) {
    if (configId !== undefined) {
      const parsedId = parseConfigurationId(configId);
      if (!parsedId) throw new Error('Invalid Agar configuration ID.');
      this.configId = parsedId;
    } else {
      try {
        const latestId = await this.request(`${MASTER_URL}/getLatestID`, {
          responseType: 'text',
        });
        const parsedId = parseConfigurationId(latestId);
        if (!parsedId) throw new Error('Agar returned an invalid configuration ID.');
        this.configId = parsedId;
      } catch (error) {
        this.onWarning(error);
      }
    }
    try {
      this.storage?.setItem('configID', this.configId);
      this.storage?.setItem('getLatestID', this.configId);
    } catch {
      // Ignore storage errors.
    }

    let data;
    try {
      data = await this.request(getConfigurationURL(this.configId));
    } catch (error) {
      this.onWarning(error);
      try {
        data = await this.request(CONFIG_FALLBACK_URL);
      } catch (fallbackError) {
        this.onWarning(fallbackError);
        return null;
      }
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      this.onWarning(new Error('Agar returned an invalid game configuration.'));
      return null;
    }
    this.gameConfiguration = data;
    this.gameConfig = data.gameConfig || data;
    this.onConfiguration(data, this.configId);
    return data;
  }

  async sendRequest(endpoint, payload) {
    await this.initialize();
    const url =
      endpoint === 'info' ? `${MASTER_URL}/info` : `${MASTER_URL}/v4/${endpoint}`;
    return this.request(url, {
      method: endpoint === 'info' ? 'GET' : 'POST',
      headers:
        endpoint === 'info'
          ? { Accept: 'application/json, text/plain, */*' }
          : {
              Accept: 'text/plain, */*, q=0.01',
              'Content-Type': 'application/octet-stream',
              'x-support-proto-version': SUPPORT_PROTO_VERSION,
              'x-client-version': String(this.version.clientVersion),
            },
      body: endpoint === 'info' ? undefined : payload,
    });
  }

  getRegionsInfo() {
    return this.sendRequest('info', null);
  }

  findServer(region, mode) {
    return this.sendRequest('findServer', encodeBouncerRequest({ region, mode }));
  }

  findServerWithFriends(region, mode, friends = this.friends) {
    return this.sendRequest(
      'findServerWithFriends',
      encodeBouncerRequest({ region, mode, friends }),
    );
  }

  createPartyToken(region, mode) {
    return this.sendRequest(
      'createToken',
      encodeBouncerRequest({ region: `${region}${mode}`, mode: '' }),
    );
  }

  async getPartyServer(region, mode = ':party') {
    const party = await this.createPartyToken(region, mode);
    if (!party?.token) throw new Error('Agar did not return a party token.');
    const server = await this.findServer(region, mode);
    return { ...server, token: party.token };
  }

  async joinParty(region, mode, token) {
    const server = await this.findServer(region, mode);
    return { ...server, token };
  }

  getServer(region, mode) {
    if (/^wss?:\/\//i.test(region)) {
      return Promise.resolve({
        endpoints: { https: region.replace(/^wss?:\/\//i, '') },
      });
    }
    if (mode === ':party') return this.getPartyServer(region, mode);
    if (mode === ':ffa' && this.friends?.length) {
      return this.findServerWithFriends(region, mode);
    }
    return this.findServer(region, mode);
  }
}
