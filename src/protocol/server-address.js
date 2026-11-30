const IP_COMPONENT_RANGES = [10, 255, 255, 255, 255];

export const AWS_REGIONS = [
  'us-east-1',
  'sa-east-1',
  'eu-west-2',
  'eu-central-1',
  'ap-northeast-1',
  'ap-southeast-1',
  'us-east-2',
  'us-west-1',
  'us-west-2',
  'af-south-1',
  'ap-east-1',
  'ap-south-2',
  'ap-southeast-3',
  'ap-southeast-4',
  'ap-south-1',
  'ap-northeast-3',
  'ap-northeast-2',
  'ap-southeast-2',
  'ca-central-1',
  'ca-west-1',
  'eu-west-1',
  'eu-south-1',
  'eu-west-3',
  'eu-south-2',
  'eu-north-1',
  'eu-central-2',
  'il-central-1',
  'me-south-1',
  'me-central-1',
];

function encodeAddressComponents(components) {
  return components.reduce((result, value, index) => {
    const radix = IP_COMPONENT_RANGES.slice(0, index).reduce(
      (product, range) => product * (range + 2),
      1,
    );
    const range = IP_COMPONENT_RANGES[index];
    return result + Math.floor((value / range) * (range + 1) + 0.5) * radix;
  }, 0);
}

export function createServerToken(webSocketUrl, currentServerToken = null) {
  const result = {
    serverToken: currentServerToken,
    partyToken: '',
    serverIP: null,
    serverArena: null,
    tokenNeedToBtoa: false,
    hasChanged: false,
  };

  if (!webSocketUrl || typeof webSocketUrl !== 'string') return result;

  const oldAddress = webSocketUrl.match(/ip-\d+/);
  const liveArena = webSocketUrl.match(/live-arena-([\w\d]+(\.tech)?)\.agar\.io/);
  const liveArenaWithPort = webSocketUrl.match(
    /livec-arena-([\w\d]+(\.tech)?)\.agar\.io:[\w\d]+/,
  );
  const miniclipArena = webSocketUrl.includes('agario.miniclippt.com');
  const versionedArena = webSocketUrl.match(
    /web-arenas-live-v25-0\.agario\.miniclippt\.com\/(.+)\/(\d+-\d+-\d+-\d+)/,
  );

  let token = null;
  if (oldAddress) {
    const address = webSocketUrl
      .replace('.agar.io', '')
      .replace(/-/g, '.')
      .match(/[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}:[0-9]{1,4}/);
    if (address) {
      result.serverIP = address[0];
      token = result.serverIP;
    }
  }

  if (/wss?:\/\//.test(webSocketUrl) && !/agar\.io|agario/.test(webSocketUrl)) {
    token = webSocketUrl.match(/wss?:\/\/(.+)/)[1];
    result.tokenNeedToBtoa = true;
    result.serverIP = token;
  }

  if (!token && versionedArena) {
    const [, region, encodedIp] = versionedArena;
    const components = [
      AWS_REGIONS.indexOf(region),
      ...encodedIp.split('-').map(Number),
    ];
    result.serverArena = encodeAddressComponents(components)
      .toString(36)
      .padStart(7, '0');
    token = result.serverArena;
  }

  if (!token && miniclipArena) {
    result.serverArena = webSocketUrl.split('/')[3];
    token = result.serverArena;
  }

  if (!token && liveArena) {
    result.serverArena = liveArena[1];
    token = result.serverArena;
  }

  if (!token && liveArenaWithPort) {
    result.serverArena = liveArenaWithPort[0];
    token = result.serverArena;
  }

  if (token) {
    result.hasChanged = result.serverToken !== token;
    result.serverToken = token;
    const party = webSocketUrl.match(/party_id=([A-Z0-9]{6})/i);
    if (party) {
      result.partyToken = party[1];
    }
  }

  return result;
}

export function decodeAddressToken(tokenStr) {
  if (!tokenStr || typeof tokenStr !== 'string') return null;
  const str = tokenStr.trim().toLowerCase();
  if (!/^[a-z0-9]{7}$/.test(str)) return null;

  let val = parseInt(str, 36);
  if (Number.isNaN(val)) return null;

  const radices = [1, 12, 3084, 792588, 203695116];
  const ranges = [10, 255, 255, 255, 255];
  const terms = [];

  for (let i = 4; i >= 0; i--) {
    const term = Math.floor(val / radices[i]);
    val %= radices[i];
    terms[i] = term;
  }

  const regionIndex = Math.round((terms[0] * ranges[0]) / (ranges[0] + 1));
  const ip1 = Math.round((terms[1] * ranges[1]) / (ranges[1] + 1));
  const ip2 = Math.round((terms[2] * ranges[2]) / (ranges[2] + 1));
  const ip3 = Math.round((terms[3] * ranges[3]) / (ranges[3] + 1));
  const ip4 = Math.round((terms[4] * ranges[4]) / (ranges[4] + 1));

  if (regionIndex < 0 || regionIndex >= AWS_REGIONS.length) return null;
  if (
    ip1 < 0 || ip1 > 255 ||
    ip2 < 0 || ip2 > 255 ||
    ip3 < 0 || ip3 > 255 ||
    ip4 < 0 || ip4 > 255
  ) {
    return null;
  }

  const region = AWS_REGIONS[regionIndex];
  return `web-arenas-live-v25-0.agario.miniclippt.com/${region}/${ip1}-${ip2}-${ip3}-${ip4}`;
}

export function createGameSocketURL(address, partyToken = '') {
  if (typeof address !== 'string' || !address.trim()) {
    throw new TypeError('A game server address is required.');
  }
  const source = address.trim();
  const url = new URL(
    /^[a-z][a-z\d+.-]*:\/\//i.test(source) ? source : `wss://${source}`,
  );
  if (url.protocol === 'http:') url.protocol = 'ws:';
  if (url.protocol === 'https:') url.protocol = 'wss:';
  if (!['ws:', 'wss:'].includes(url.protocol)) {
    throw new TypeError('The game server must use WebSocket or HTTPS.');
  }
  url.hash = '';
  if (partyToken) url.searchParams.set('party_id', partyToken);
  return url.href;
}

const MODE_NAMES = {
  ffa: ':ffa',
  exp: ':experimental',
  experimental: ':experimental',
  tm: ':teams',
  teams: ':teams',
  br: ':battleroyale',
  battleroyale: ':battleroyale',
  'battle-royale': ':battleroyale',
  party: ':party',
};

function serverResult(address, mode) {
  try {
    const url = new URL(createGameSocketURL(address));
    const bareInput = address.trim().replace(/^(?:https?|wss?):\/\//i, '');
    const explicitPort = /^[^/?#]+:(\d+)(?=[/?#]|$)/.exec(bareInput);
    const authority =
      explicitPort && !url.port && url.pathname !== '/'
        ? `${url.hostname}:${explicitPort[1]}`
        : url.host;
    return {
      kind: 'server',
      mode,
      address: `${authority}${url.pathname}${url.search}`,
    };
  } catch {
    return null;
  }
}

export function parseRoomInput(value, preferredMode = ':party') {
  if (typeof value !== 'string' || !value.trim()) return null;
  let input = value.trim();
  let mode = preferredMode;
  const modePrefix =
    /^:?(ffa|exp|experimental|tm|teams|br|battleroyale|battle-royale|party):(.+)$/i.exec(
      input,
    );
  if (modePrefix) {
    mode = MODE_NAMES[modePrefix[1].toLowerCase()];
    input = modePrefix[2].trim();
  }
  const partyLink =
    /^(?:(?:https?:\/\/)?(?:www\.)?agar\.io\/)?#([a-z\d_-]{5,12})$/i.exec(input);
  if (partyLink) {
    return { kind: 'party', mode: ':party', partyToken: partyLink[1] };
  }

  const legacyArena = /^([a-z\d_]{5,8}):(\d{1,5})$/i.exec(input);
  if (legacyArena && modePrefix) {
    return serverResult(
      `live-arena-${legacyArena[1]}.agar.io:${legacyArena[2]}`,
      mode,
    );
  }
  const oldIpCode =
    /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3}):(\d{1,5})$/.exec(input);
  if (oldIpCode && modePrefix) {
    return serverResult(
      `ip-${oldIpCode.slice(1, 5).join('-')}.tech.agar.io:${oldIpCode[5]}`,
      mode,
    );
  }

  if (
    /^wss?:\/\//i.test(input) ||
    /^https?:\/\//i.test(input) ||
    /^(?:[a-z\d-]+\.)+[a-z\d-]+(?::\d+)?(?:[/?].*)?$/i.test(input) ||
    /^\[[\da-f:]+\](?::\d+)?(?:[/?].*)?$/i.test(input)
  ) {
    return serverResult(input, mode);
  }

  const decodedAddress = decodeAddressToken(input);
  if (decodedAddress) return serverResult(decodedAddress, mode);

  if (/^[a-z\d_-]{5,12}$/i.test(input)) {
    return { kind: 'party', mode: ':party', partyToken: input };
  }
  return null;
}
