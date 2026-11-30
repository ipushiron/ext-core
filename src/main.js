import { MasterClient } from './protocol/master-client.js';
import { parseRoomInput } from './protocol/server-address.js';
import { AuthManager } from './auth/AuthManager.js';
import { WorldState } from './game/world.js';
import { SkinResolver } from './game/skin-resolver.js';
import { GameRenderer } from './game/renderer.js';
import { GameClient } from './game/client.js';
import { applyI18n } from './i18n/index.js';
import { ShopManager } from './features/shop-manager.js';

const SETTINGS_KEY = 'ext_core_settings_v1';

const DEFAULT_SETTINGS = {
  skinsEnabled: true,
  namesEnabled: true,
  noColors: false,
  darkTheme: false,
  showMass: false,
  skipStats: false,
  region: 'JP-Tokyo',
};

function loadSettings() {
  try {
    const raw = window.localStorage?.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function saveSettings(settings) {
  try {
    window.localStorage?.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage errors.
  }
}

function formatDuration(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(s / 60);
  const secs = String(s % 60).padStart(2, '0');
  return `${mins}:${secs}`;
}

function initApp() {
  applyI18n(document);

  const settings = loadSettings();
  const world = new WorldState();
  const skinResolver = new SkinResolver();
  const canvas = document.getElementById('canvas');
  const renderer = new GameRenderer(canvas, world, settings, skinResolver);
  const masterClient = new MasterClient({
    onConfiguration: (data, configId) => {
      skinResolver.indexConfiguration(data, configId);
      if (shopManager?.modalOpen) shopManager.renderModal();
    },
  });
  let shopManager = null;

  const el = {
    overlays: document.getElementById('overlays'),
    helloContainer: document.getElementById('helloContainer'),
    mainPanel: document.getElementById('mainPanel'),
    connecting: document.getElementById('connecting'),
    stats: document.getElementById('stats'),
    statsGraph: document.getElementById('statsGraph'),
    nick: document.getElementById('nick'),
    gamemode: document.getElementById('gamemode'),
    region: document.getElementById('region'),
    settingsBox: document.getElementById('settings'),
    socialLogin: document.getElementById('socialLoginContainer'),
    instructions: document.getElementById('instructions'),
    versionTag: document.getElementById('version-tag'),
    joinPartyToken: document.getElementById('joinPartyToken'),
    profileName: document.querySelector('.agario-profile-name'),
    profilePic: document.querySelector('.agario-profile-picture'),
    profileStar: document.querySelector('.agario-profile-panel .progress-bar-star'),
    expText: document.querySelector('.agario-exp-bar .progress-bar-text'),
    expBar: document.querySelector('.agario-exp-bar .progress-bar'),
    walletLabel: document.querySelector('.agario-wallet-label'),
  };

  let overlayVisible = true;
  let statsVisible = false;
  let mouseX = window.innerWidth / 2;
  let mouseY = window.innerHeight / 2;
  let lastSentX = NaN;
  let lastSentY = NaN;
  const keyState = { space: false, w: false, q: false };

  function setNeedsServerDisabled(disabled) {
    document.querySelectorAll('.btn-needs-server').forEach((btn) => {
      btn.disabled = disabled;
    });
  }

  function showOverlays() {
    overlayVisible = true;
    statsVisible = false;
    el.stats.style.display = 'none';
    el.mainPanel.style.display = 'inline-block';
    el.overlays.style.display = 'block';
  }

  function hideOverlays() {
    overlayVisible = false;
    statsVisible = false;
    el.stats.style.display = 'none';
    el.mainPanel.style.display = 'none';
    el.overlays.style.display = 'none';
  }

  function showStats() {
    if (settings.skipStats) {
      showOverlays();
      return;
    }
    overlayVisible = true;
    statsVisible = true;
    el.mainPanel.style.display = 'none';
    el.stats.style.display = 'inline-block';
    el.overlays.style.display = 'block';

    const st = world.stats;
    const aliveSeconds = (st.endTime - st.startTime) / 1000;
    const setText = (sel, text) => {
      const node = document.querySelector(sel);
      if (node) node.textContent = String(text);
    };
    setText('.stats-food-eaten', st.foodEaten);
    setText('.stats-highest-mass', st.highestMass);
    setText('.stats-time-alive', formatDuration(aliveSeconds));
    setText('.stats-leaderboard-time', formatDuration(st.leaderboardTime));
    setText('.stats-cells-eaten', st.cellsEaten);
    setText('.stats-top-position', st.topPosition || ':(');
    renderer.drawStatsGraph(el.statsGraph);
  }

  function updateProfileUI(profile) {
    el.helloContainer.setAttribute('data-logged-in', profile.loggedIn ? '1' : '0');
    el.helloContainer.setAttribute(
      'data-has-account-data',
      profile.loggedIn ? '1' : '0',
    );
    if (el.profileName) el.profileName.textContent = profile.name || 'Guest';
    if (el.profilePic && profile.picture) el.profilePic.src = profile.picture;
    if (el.profileStar) el.profileStar.textContent = String(profile.level || 1);
    const xpNeeded = profile.xpNeeded || 50;
    if (el.expText) el.expText.textContent = `${profile.xp || 0}/${xpNeeded} XP`;
    if (el.expBar) {
      const pct = Math.min(100, ((profile.xp || 0) / xpNeeded) * 88);
      el.expBar.style.width = `${pct.toFixed(2)}%`;
    }
    if (el.walletLabel) el.walletLabel.textContent = String(profile.coins || 0);
  }

  function updatePartyTokenDisplays(token) {
    const shareText = token ? `agar.io/#${encodeURIComponent(token)}` : '??????';
    document.querySelectorAll('.partyToken').forEach((input) => {
      input.value = shareText;
    });
  }

  const authManager = new AuthManager({
    onAuthChange: () => {
      if (client.isReady) {
        client.sendAccountLogin().catch(() => {});
      }
    },
    onProfileUpdate: updateProfileUI,
  });

  const client = new GameClient({
    masterClient,
    authManager,
    world,
    onConnected: () => {
      el.connecting.style.display = 'none';
      setNeedsServerDisabled(false);
      if (el.versionTag) {
        el.versionTag.textContent = `v${masterClient.version.versionString} (proto 23)`;
      }
    },
    onDisconnected: () => {
      setNeedsServerDisabled(true);
    },
    onSpawned: () => {
      hideOverlays();
    },
    onDeath: () => {
      showStats();
    },
    onLeaderboard: () => {
      renderer.rebuildLeaderboard();
    },
    onMobileMessage: (message) => {
      shopManager?.handleMobileMessage(message);
    },
  });

  shopManager = new ShopManager({
    sendPacket: (packet) => client.sendEncrypted(packet),
    masterClient,
    skinResolver,
    onAccountUpdate: (partial) => {
      Object.assign(authManager.profile, partial);
      updateProfileUI(authManager.profile);
    },
  });
  shopManager.mount();

  // Diagnostic handle (tokens are never exposed).
  Object.defineProperty(window, 'extCoreProtocolState', {
    configurable: true,
    get: () => client.getDiagnosticState(),
  });

  // Restore settings & profile
  updateProfileUI(authManager.profile);
  document.getElementById('noSkins').checked = !settings.skinsEnabled;
  document.getElementById('noNames').checked = !settings.namesEnabled;
  document.getElementById('noColors').checked = settings.noColors;
  document.getElementById('showMass').checked = settings.showMass;
  document.getElementById('darkTheme').checked = settings.darkTheme;
  document.getElementById('skipStats').checked = settings.skipStats;
  if (settings.region) el.region.value = settings.region;

  function connectSelected() {
    const region = el.region.value;
    const mode = el.gamemode.value || ':ffa';
    if (!region || mode === ':party') return;
    el.connecting.style.display = 'block';
    setNeedsServerDisabled(true);
    client.connectRegion(region, mode).catch(() => {
      el.connecting.style.display = 'none';
      setNeedsServerDisabled(false);
    });
  }

  async function refreshRegionCounts() {
    try {
      const info = await masterClient.getRegionsInfo();
      if (!info?.regions) return;
      const counts = {};
      for (const [key, value] of Object.entries(info.regions)) {
        const base = key.split(':')[0];
        counts[base] = (counts[base] || 0) + (value.numPlayers || 0);
      }
      for (const option of el.region.options) {
        if (!option.value) continue;
        if (!option.dataset.baseLabel) option.dataset.baseLabel = option.textContent;
        const count = counts[option.value];
        if (count !== undefined) {
          option.textContent = `${option.dataset.baseLabel} (${count} players)`;
        }
      }
    } catch {
      // Region counts are optional.
    }
  }

  // UI event handlers
  el.region.addEventListener('change', () => {
    settings.region = el.region.value;
    saveSettings(settings);
    connectSelected();
  });

  el.gamemode.addEventListener('change', () => {
    const mode = el.gamemode.value;
    el.helloContainer.setAttribute('data-gamemode', mode);
    if (mode !== ':party') {
      el.helloContainer.setAttribute('data-party-state', '0');
      connectSelected();
    }
  });

  document.getElementById('btnPlay').addEventListener('click', () => {
    hideOverlays();
    client.spawn(el.nick.value);
  });
  document.getElementById('btnPlayGuest').addEventListener('click', () => {
    hideOverlays();
    client.spawn(el.nick.value);
  });
  document.getElementById('btnLoginPlay').addEventListener('click', () => {
    const open = el.socialLogin.style.display === 'none';
    el.socialLogin.style.display = open ? 'block' : 'none';
    el.settingsBox.style.display = 'none';
    el.instructions.style.display = open ? 'none' : 'block';
  });
  document.getElementById('btnSettings').addEventListener('click', () => {
    const open = el.settingsBox.style.display === 'none';
    el.settingsBox.style.display = open ? 'block' : 'none';
    el.socialLogin.style.display = 'none';
    el.instructions.style.display = open ? 'none' : 'block';
  });
  document.getElementById('btnSpectate').addEventListener('click', () => {
    hideOverlays();
    client.spectate();
  });
  document.getElementById('btnLogout').addEventListener('click', () => {
    authManager.logout();
    shopManager.reset();
    connectSelected();
  });
  document.getElementById('btnFbLogin').addEventListener('click', () => {
    authManager.loginWithFacebook().catch((err) => alert(err.message));
  });
  document.getElementById('gplusLogin').addEventListener('click', () => {
    authManager.loginWithGoogle().catch((err) => alert(err.message));
  });
  document.getElementById('statsContinue').addEventListener('click', () => {
    showOverlays();
  });

  // Settings checkboxes
  document.getElementById('noSkins').addEventListener('change', (e) => {
    settings.skinsEnabled = !e.target.checked;
    saveSettings(settings);
  });
  document.getElementById('noNames').addEventListener('change', (e) => {
    settings.namesEnabled = !e.target.checked;
    saveSettings(settings);
    renderer.rebuildLeaderboard();
  });
  document.getElementById('noColors').addEventListener('change', (e) => {
    settings.noColors = e.target.checked;
    saveSettings(settings);
  });
  document.getElementById('showMass').addEventListener('change', (e) => {
    settings.showMass = e.target.checked;
    saveSettings(settings);
  });
  document.getElementById('darkTheme').addEventListener('change', (e) => {
    settings.darkTheme = e.target.checked;
    saveSettings(settings);
  });
  document.getElementById('skipStats').addEventListener('change', (e) => {
    settings.skipStats = e.target.checked;
    saveSettings(settings);
  });

  // Party controls
  document.getElementById('btnCreateParty').addEventListener('click', async () => {
    const region = el.region.value || 'JP-Tokyo';
    el.gamemode.value = ':party';
    el.helloContainer.setAttribute('data-gamemode', ':party');
    el.helloContainer.setAttribute('data-party-state', '3');
    try {
      const server = await client.createParty(region);
      if (!server?.token) throw new Error('Missing party token');
      updatePartyTokenDisplays(server.token);
      el.helloContainer.setAttribute('data-party-state', '1');
      if (window.history?.replaceState) {
        window.history.replaceState({}, document.title, `#${encodeURIComponent(server.token)}`);
      }
    } catch {
      el.helloContainer.setAttribute('data-party-state', '6');
    }
  });

  document.getElementById('btnShowJoinParty').addEventListener('click', () => {
    el.joinPartyToken.value = '';
    el.helloContainer.setAttribute('data-party-state', '2');
  });

  async function handleJoinParty(rawInput) {
    const parsed = parseRoomInput(rawInput, ':party');
    if (!parsed) {
      el.helloContainer.setAttribute('data-party-state', '6');
      return;
    }
    const region = el.region.value || 'JP-Tokyo';
    el.gamemode.value = ':party';
    el.helloContainer.setAttribute('data-gamemode', ':party');
    el.helloContainer.setAttribute('data-party-state', '4');
    try {
      if (parsed.kind === 'server') {
        client.connectToAddress(parsed.address);
        updatePartyTokenDisplays(parsed.address);
      } else {
        await client.joinParty(region, parsed.partyToken);
        updatePartyTokenDisplays(parsed.partyToken);
        if (window.history?.replaceState) {
          window.history.replaceState(
            {},
            document.title,
            `#${encodeURIComponent(parsed.partyToken)}`,
          );
        }
      }
      el.helloContainer.setAttribute('data-party-state', '5');
    } catch {
      el.helloContainer.setAttribute('data-party-state', '6');
    }
  }

  document.getElementById('btnJoinPartyConfirm').addEventListener('click', () => {
    handleJoinParty(el.joinPartyToken.value);
  });
  document.getElementById('btnPartyBack').addEventListener('click', () => {
    el.helloContainer.setAttribute('data-party-state', '0');
  });
  document.getElementById('btnCancelParty').addEventListener('click', () => {
    el.helloContainer.setAttribute('data-party-state', '0');
    el.gamemode.value = '';
    el.helloContainer.setAttribute('data-gamemode', '');
    if (window.history?.replaceState) {
      window.history.replaceState({}, document.title, window.location.pathname);
    }
    connectSelected();
  });

  document.querySelectorAll('.copy-party-token').forEach((btn) => {
    btn.addEventListener('click', () => {
      const input = btn.parentElement?.querySelector('.partyToken');
      if (!input) return;
      input.select();
      navigator.clipboard?.writeText(input.value).catch(() => {
        document.execCommand?.('copy');
      });
    });
  });

  // Canvas & keyboard input
  canvas.addEventListener('mousemove', (event) => {
    mouseX = event.clientX;
    mouseY = event.clientY;
  });

  canvas.addEventListener('mousedown', (event) => {
    mouseX = event.clientX;
    mouseY = event.clientY;
    sendMouseTarget();
  });

  window.addEventListener(
    'wheel',
    (event) => {
      if (overlayVisible) return;
      const factor = Math.pow(0.9, event.deltaY / 100);
      world.camera.zoom = Math.max(0.25, Math.min(4, world.camera.zoom * factor));
    },
    { passive: true },
  );

  window.addEventListener('keydown', (event) => {
    const tag = event.target?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') {
      if (event.key === 'Escape') showOverlays();
      return;
    }
    if (event.code === 'Space' && !keyState.space) {
      event.preventDefault();
      keyState.space = true;
      sendMouseTarget(true);
      client.sendSplit();
    } else if (event.code === 'KeyW' && !keyState.w) {
      keyState.w = true;
      sendMouseTarget(true);
      client.sendEject();
    } else if (event.code === 'KeyQ' && !keyState.q) {
      keyState.q = true;
      client.sendKeyQDown();
    } else if (event.code === 'Escape') {
      event.preventDefault();
      if (overlayVisible && !statsVisible && (world.isPlaying || world.isSpectating)) {
        hideOverlays();
      } else {
        showOverlays();
      }
    }
  });

  window.addEventListener('keyup', (event) => {
    if (event.code === 'Space') keyState.space = false;
    else if (event.code === 'KeyW') keyState.w = false;
    else if (event.code === 'KeyQ' && keyState.q) {
      keyState.q = false;
      client.sendKeyQUp();
    }
  });

  window.addEventListener('blur', () => {
    if (keyState.q) client.sendKeyQUp();
    keyState.space = keyState.w = keyState.q = false;
  });

  function sendMouseTarget(force = false) {
    if (!client.isReady || overlayVisible) return;
    const dx = mouseX - renderer.width / 2;
    const dy = mouseY - renderer.height / 2;
    if (!force && dx * dx + dy * dy < 64) return;
    const pt = renderer.screenToWorld(mouseX, mouseY);
    if (!force && Math.abs(pt.x - lastSentX) < 0.01 && Math.abs(pt.y - lastSentY) < 0.01) {
      return;
    }
    lastSentX = pt.x;
    lastSentY = pt.y;
    client.sendMove(pt.x, pt.y);
  }

  function resizeLayout() {
    renderer.resize();
    const h = el.helloContainer.offsetHeight;
    const vh = window.innerHeight;
    if (h > vh / 1.1) {
      el.helloContainer.style.transform = `translate(-50%, -50%) scale(${vh / h / 1.1})`;
    } else {
      el.helloContainer.style.transform = 'translate(-50%, -50%)';
    }
  }

  window.addEventListener('resize', resizeLayout);
  resizeLayout();

  // Periodic timers
  setInterval(() => sendMouseTarget(false), 40);
  setInterval(() => {
    if (world.isPlaying) {
      world.stats.massHistory.push(world.totalScore / 100);
      if (world.stats.massHistory.length > 600) world.stats.massHistory.shift();
    }
  }, 250);
  setInterval(() => {
    if (!world.isPlaying) return;
    const selfRow = world.leaderboard.find((row) => row.isSelf);
    if (selfRow) {
      world.stats.leaderboardTime++;
      if (!world.stats.topPosition || selfRow.rank < world.stats.topPosition) {
        world.stats.topPosition = selfRow.rank;
      }
    }
  }, 1000);

  function frameLoop() {
    renderer.drawFrame(Date.now(), overlayVisible);
    window.requestAnimationFrame(frameLoop);
  }
  window.requestAnimationFrame(frameLoop);

  // Initialize SDKs & Master discovery
  authManager.initSDKs();
  showOverlays();
  refreshRegionCounts();
  setInterval(refreshRegionCounts, 180_000);

  if (window.location.hash && window.location.hash.length >= 6) {
    handleJoinParty(window.location.hash);
  } else {
    connectSelected();
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initApp, { once: true });
} else {
  initApp();
}
