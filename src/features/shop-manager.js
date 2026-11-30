import {
  MobileMessageType,
  createActivateBoostPacket,
  createSkinSelectPacket,
  createSoftPurchasePacket,
  createTimedEventPacket,
} from '../protocol/account-protocol.js';

export const BOOSTS_CATALOG = Object.freeze({
  mass_boost_3x_24h: { price: 990, name: 'Mass 3X / 24H', category: 'mass' },
  mass_boost_3x_1h: { price: 490, name: 'Mass 3X / 1H', category: 'mass' },
  mass_boost_2x_24h: { price: 790, name: 'Mass 2X / 24H', category: 'mass' },
  mass_boost_2x_1h: { price: 290, name: 'Mass 2X / 1H', category: 'mass' },
  xp_boost_3x_24h: { price: 990, name: 'XP 3X / 24H', category: 'xp' },
  xp_boost_3x_1h: { price: 490, name: 'XP 3X / 1H', category: 'xp' },
  xp_boost_2x_24h: { price: 790, name: 'XP 2X / 24H', category: 'xp' },
  xp_boost_2x_1h: { price: 290, name: 'XP 2X / 1H', category: 'xp' },
});

function formatRemaining(ms) {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hours > 0) {
    return `${hours}h ${String(mins).padStart(2, '0')}m`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function agarExpForLevel(level) {
  if (level <= 1) return 50;
  if (level === 2) return 125;
  if (level === 3) return 250;
  if (level === 4) return 500;
  let total = 0;
  for (let i = 1; i <= level; i++) total += i * 100;
  return total - 500;
}

/**
 * Phase 2 account economy & shop manager:
 * Handles wallet coins/DNA, owned/shop skins, mass/XP boosts, and hourly free coins.
 */
export class ShopManager {
  constructor({ sendPacket, masterClient, skinResolver, onAccountUpdate = () => {} }) {
    this.sendPacket = sendPacket;
    this.masterClient = masterClient;
    this.skinResolver = skinResolver;
    this.onAccountUpdate = onAccountUpdate;

    this.activeTab = 'owned';
    this.modalOpen = false;
    this.statusMessage = '';
    this.reset();
    this.timerInterval = null;
  }

  reset() {
    this.state = {
      loggedIn: false,
      coins: 0,
      dna: 0,
      boosts: {},
      activeMassBoost: null, // { productId, expiresAt }
      activeXpBoost: null, // { productId, expiresAt }
      ownedSkins: new Map(), // productId -> { productId, url, fallbackUrl, amount }
      equippedSkinProductId: '',
      equippedSkinUrl: '',
    };
    this.renderPanelSummary();
    if (this.modalOpen) this.renderModal();
  }

  mount() {
    this.dom = {
      overlay: document.getElementById('shopModalOverlay'),
      closeBtn: document.getElementById('shopModalClose'),
      coinsLabel: document.getElementById('shopModalCoins'),
      dnaLabel: document.getElementById('shopModalDna'),
      status: document.getElementById('shopModalStatus'),
      body: document.getElementById('shopModalBody'),
      tabButtons: Array.from(document.querySelectorAll('[data-shop-tab]')),
      walletLabel: document.querySelector('.agario-wallet-label'),
      skinPreviewImg: document.getElementById('equippedSkinImg'),
      skinLabel: document.getElementById('skinLabel'),
      xpTimer: document.querySelector('#boostButton .timer'),
      massTimer: document.querySelector('#massButton .timer'),
    };

    document.getElementById('openShopBtn')?.addEventListener('click', () => {
      this.openModal('skins');
    });
    document.getElementById('skinButton')?.addEventListener('click', () => {
      this.openModal('owned');
    });
    document.getElementById('boostButton')?.addEventListener('click', () => {
      this.openModal('xp');
    });
    document.getElementById('massButton')?.addEventListener('click', () => {
      this.openModal('mass');
    });
    document.getElementById('freeCoins')?.addEventListener('click', () => {
      this.claimFreeCoins();
    });

    this.dom.closeBtn?.addEventListener('click', () => this.closeModal());
    this.dom.overlay?.addEventListener('click', (event) => {
      if (event.target === this.dom.overlay) this.closeModal();
    });

    for (const btn of this.dom.tabButtons) {
      btn.addEventListener('click', () => {
        this.activeTab = btn.dataset.shopTab;
        this.renderModal();
      });
    }

    this.dom.body?.addEventListener('click', (event) => {
      const equipEl = event.target.closest('[data-equip-skin]');
      if (equipEl) {
        this.equipSkin(equipEl.dataset.equipSkin);
        return;
      }
      const buySkinEl = event.target.closest('[data-buy-skin]');
      if (buySkinEl) {
        this.buyShopItem(buySkinEl.dataset.buySkin);
        return;
      }
      const buyBoostEl = event.target.closest('[data-buy-boost]');
      if (buyBoostEl) {
        this.buyShopItem(`1_${buyBoostEl.dataset.buyBoost}`);
        return;
      }
      const useBoostEl = event.target.closest('[data-use-boost]');
      if (useBoostEl) {
        this.activateBoost(useBoostEl.dataset.useBoost);
      }
    });

    this.timerInterval = setInterval(() => this.updateBoostTimers(), 1000);
    this.renderPanelSummary();
  }

  openModal(tab = 'owned') {
    this.activeTab = tab;
    this.modalOpen = true;
    this.dom?.overlay?.classList.add('open');
    this.renderModal();
  }

  closeModal() {
    this.modalOpen = false;
    this.dom?.overlay?.classList.remove('open');
  }

  setStatus(message) {
    this.statusMessage = message;
    if (this.dom?.status) this.dom.status.textContent = message;
  }

  ensureLoggedIn() {
    if (!this.state.loggedIn) {
      this.setStatus('Please sign in with Facebook or Google and connect to a server first.');
      return false;
    }
    return true;
  }

  claimFreeCoins() {
    if (!this.ensureLoggedIn()) return false;
    const sent = this.sendPacket(createTimedEventPacket('hourlyBonus'));
    if (sent) this.setStatus('Requested hourly free coins.');
    return sent;
  }

  equipSkin(productId) {
    if (!this.ensureLoggedIn() || !productId) return false;
    const sent = this.sendPacket(createSkinSelectPacket(productId));
    if (sent) this.setStatus(`Equipping ${productId}...`);
    return sent;
  }

  buyShopItem(purchaseId) {
    if (!this.ensureLoggedIn() || !purchaseId) return false;
    const sent = this.sendPacket(createSoftPurchasePacket(purchaseId));
    if (sent) this.setStatus(`Purchasing ${purchaseId}...`);
    return sent;
  }

  activateBoost(boostId) {
    if (!this.ensureLoggedIn() || !boostId) return false;
    const sent = this.sendPacket(createActivateBoostPacket(boostId));
    if (sent) this.setStatus(`Activating ${boostId}...`);
    return sent;
  }

  handleMobileMessage(message) {
    if (!message) return;

    switch (message.type) {
      case MobileMessageType.LoginResponse: {
        const res = message.loginResponseField;
        if (!res) break;
        this.state.loggedIn = true;
        this.applyWalletItems(res.userWallet || []);
        this.applyActiveBoosts(res.userBoosts || []);
        this.applyUserSettings(res.userSettings || []);
        if (res.userInfo) {
          const level = Number(res.userInfo.level) || 1;
          this.onAccountUpdate({
            coins: this.state.coins,
            level,
            xp: Number(res.userInfo.xp) || 0,
            xpNeeded: agarExpForLevel(level),
          });
        }
        break;
      }
      case MobileMessageType.SoftPurchaseResponse: {
        const res = message.softPurchaseResponseField;
        if (res?.productUpdates) this.applyProductUpdates(res.productUpdates);
        if (res?.result === 0 || res?.result === 1) {
          this.setStatus(`Purchase completed: ${res.purchaseId || ''}`.trim());
        } else if (res?.result !== undefined) {
          this.setStatus(`Purchase failed (code ${res.result}).`);
        }
        break;
      }
      case MobileMessageType.UpdateUserSettingsResponse: {
        const res = message.updateUserSettingsResponseField;
        if (res?.updatedUserSettings) {
          this.applyUserSettings(res.updatedUserSettings);
          this.setStatus('Skin equipped.');
        }
        break;
      }
      case MobileMessageType.ActivateTimedEventResponse: {
        const res = message.activateTimedEventResponseField;
        if (res?.productUpdates) this.applyProductUpdates(res.productUpdates);
        this.setStatus('Free coins updated.');
        break;
      }
      case MobileMessageType.ActivateBoostResponse: {
        const res = message.activateBoostResponseField;
        if (res?.productUpdates) this.applyProductUpdates(res.productUpdates);
        if (res?.userBoostItem) this.applyActiveBoosts([res.userBoostItem]);
        this.setStatus('Boost activated.');
        break;
      }
      case MobileMessageType.GameOver: {
        const res = message.gameOverField;
        if (res?.productUpdates) this.applyProductUpdates(res.productUpdates);
        const levelUpdate = res?.xpLevelUpdates?.[0];
        if (levelUpdate) {
          const level = Number(levelUpdate.finalLevel) || 1;
          this.onAccountUpdate({
            coins: this.state.coins,
            level,
            xp: Number(levelUpdate.finalXpForLevel) || 0,
            xpNeeded: agarExpForLevel(level),
          });
        }
        break;
      }
      default:
        return;
    }

    this.renderPanelSummary();
    if (this.modalOpen) this.renderModal();
  }

  applyProductUpdates(updates) {
    const items = [];
    for (const update of updates) {
      if (update?.userWalletItem) items.push(update.userWalletItem);
    }
    this.applyWalletItems(items);
  }

  applyWalletItems(items) {
    for (const item of items) {
      if (!item) continue;
      switch (item.type) {
        case 1:
          if (item.productId === 'coin' || item.productId === 'coins') {
            this.state.coins = Number(item.amount) || 0;
          } else if (item.productId === 'dna') {
            this.state.dna = Number(item.amount) || 0;
          }
          break;
        case 2:
          this.state.boosts[item.productId] = Number(item.amount) || 0;
          break;
        case 3:
        case 11: {
          const resolved = this.skinResolver?.resolveProductSkin(item.productId);
          if (!resolved?.url) break;
          this.state.ownedSkins.set(item.productId, {
            productId: item.productId,
            url: resolved.url,
            fallbackUrl: resolved.fallbackUrl,
            amount: Number(item.amount) || 1,
          });
          break;
        }
        default:
          break;
      }
    }
    this.onAccountUpdate({ coins: this.state.coins });
  }

  applyActiveBoosts(boosts) {
    const now = Date.now();
    for (const boost of boosts) {
      if (!boost?.productId) continue;
      const expiresAt = now + Math.max(0, Number(boost.expiresInSeconds) || 0) * 1000;
      if (boost.productId.startsWith('mass')) {
        this.state.activeMassBoost = { productId: boost.productId, expiresAt };
      } else if (boost.productId.startsWith('xp')) {
        this.state.activeXpBoost = { productId: boost.productId, expiresAt };
      }
    }
    this.updateBoostTimers();
  }

  applyUserSettings(settingsList) {
    for (const entry of settingsList) {
      if (entry?.key === 1 && entry.valueString) {
        this.state.equippedSkinProductId = entry.valueString;
        const resolved = this.skinResolver?.resolveProductSkin(entry.valueString);
        this.state.equippedSkinUrl = resolved?.url || '';
      }
    }
  }

  updateBoostTimers() {
    const now = Date.now();
    if (this.dom?.xpTimer) {
      const xp = this.state.activeXpBoost;
      this.dom.xpTimer.textContent =
        xp && xp.expiresAt > now ? formatRemaining(xp.expiresAt - now) : '';
    }
    if (this.dom?.massTimer) {
      const mass = this.state.activeMassBoost;
      this.dom.massTimer.textContent =
        mass && mass.expiresAt > now ? formatRemaining(mass.expiresAt - now) : '';
    }
  }

  renderPanelSummary() {
    if (!this.dom) return;
    if (this.dom.walletLabel) {
      this.dom.walletLabel.textContent = String(this.state.coins);
    }
    if (this.dom.skinPreviewImg) {
      if (this.state.equippedSkinUrl) {
        this.dom.skinPreviewImg.src = this.state.equippedSkinUrl;
        this.dom.skinPreviewImg.style.display = 'block';
        if (this.dom.skinLabel) this.dom.skinLabel.style.display = 'none';
      } else {
        this.dom.skinPreviewImg.style.display = 'none';
        if (this.dom.skinLabel) this.dom.skinLabel.style.display = 'block';
      }
    }
    this.updateBoostTimers();
  }

  attachImageFallback(img, url, fallbackUrl) {
    img.referrerPolicy = 'no-referrer';
    img.onerror = () => {
      if (fallbackUrl && img.src !== fallbackUrl) {
        this.skinResolver?.markFallback(url, fallbackUrl);
        img.src = fallbackUrl;
        return;
      }
      img.onerror = null;
    };
  }

  renderModal() {
    if (!this.dom?.body) return;
    if (this.dom.coinsLabel) this.dom.coinsLabel.textContent = `Coins: ${this.state.coins}`;
    if (this.dom.dnaLabel) this.dom.dnaLabel.textContent = `DNA: ${this.state.dna}`;
    if (this.dom.status) this.dom.status.textContent = this.statusMessage;

    for (const btn of this.dom.tabButtons) {
      btn.classList.toggle('active', btn.dataset.shopTab === this.activeTab);
    }

    this.dom.body.innerHTML = '';

    if (this.activeTab === 'owned') {
      this.renderOwnedSkins(this.dom.body);
    } else if (this.activeTab === 'skins') {
      this.renderShopSkins(this.dom.body);
    } else if (this.activeTab === 'mass' || this.activeTab === 'xp') {
      this.renderBoosts(this.dom.body, this.activeTab);
    }
  }

  renderOwnedSkins(container) {
    if (!this.state.ownedSkins.size) {
      container.innerHTML = `<div class="shop-empty-note">${
        this.state.loggedIn
          ? 'No owned skins found on this account.'
          : 'Sign in and connect to a server to load your owned skins.'
      }</div>`;
      return;
    }

    const grid = document.createElement('div');
    grid.className = 'shop-skins-grid';
    for (const skin of this.state.ownedSkins.values()) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'shop-skin-card';
      if (this.state.equippedSkinProductId === skin.productId) {
        card.classList.add('equipped');
      }
      card.dataset.equipSkin = skin.productId;
      card.title = skin.productId;

      const img = document.createElement('img');
      img.src = skin.url;
      img.alt = skin.productId;
      this.attachImageFallback(img, skin.url, skin.fallbackUrl);

      const name = document.createElement('span');
      name.className = 'shop-skin-name';
      name.textContent = skin.productId.replace(/^skin_/, '');

      card.append(img, name);
      grid.appendChild(card);
    }
    container.appendChild(grid);
  }

  renderShopSkins(container) {
    const softPurchases =
      this.masterClient?.gameConfig?.['Wallet - Soft Purchases'];
    if (!Array.isArray(softPurchases)) {
      container.innerHTML =
        '<div class="shop-empty-note">Shop catalog has not loaded yet.</div>';
      return;
    }

    const grid = document.createElement('div');
    grid.className = 'shop-skins-grid';
    let count = 0;

    for (let i = softPurchases.length - 1; i >= 0; i--) {
      const entry = softPurchases[i];
      if (
        entry?.family !== 'wallet_premium_skin' &&
        entry?.family !== 'wallet_promo_skin'
      ) {
        continue;
      }
      const productId = entry.id.replace(/^1_/, '');
      if (this.state.ownedSkins.has(productId)) continue;
      const resolved = this.skinResolver?.resolveProductSkin(productId);
      if (!resolved?.url) continue;

      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'shop-skin-card';
      card.dataset.buySkin = entry.id;
      card.title = `${productId} (${entry.currencyAmount} coins)`;

      const img = document.createElement('img');
      img.src = resolved.url;
      img.alt = productId;
      this.attachImageFallback(img, resolved.url, resolved.fallbackUrl);

      const name = document.createElement('span');
      name.className = 'shop-skin-name';
      name.textContent = productId.replace(/^skin_/, '');

      const price = document.createElement('span');
      price.className = 'shop-skin-price';
      price.textContent = `${entry.currencyAmount} coins`;

      card.append(img, name, price);
      grid.appendChild(card);
      count++;
    }

    if (!count) {
      container.innerHTML =
        '<div class="shop-empty-note">No purchasable skins available.</div>';
      return;
    }
    container.appendChild(grid);
  }

  renderBoosts(container, category) {
    const list = document.createElement('div');
    list.className = 'shop-boosts-list';

    const active =
      category === 'mass' ? this.state.activeMassBoost : this.state.activeXpBoost;
    if (active && active.expiresAt > Date.now()) {
      const banner = document.createElement('div');
      banner.className = 'alert alert-success';
      banner.style.marginBottom = '6px';
      banner.textContent = `Active: ${BOOSTS_CATALOG[active.productId]?.name || active.productId} (${formatRemaining(active.expiresAt - Date.now())} left)`;
      list.appendChild(banner);
    }

    for (const [id, info] of Object.entries(BOOSTS_CATALOG)) {
      if (info.category !== category) continue;
      const owned = this.state.boosts[id] || 0;
      const row = document.createElement('div');
      row.className = 'shop-boost-row';

      const left = document.createElement('div');
      left.className = 'shop-boost-info';
      left.innerHTML = `
        <span class="shop-boost-title">${info.name}</span>
        <span class="shop-boost-meta">Owned: ${owned} · Price: ${info.price} coins</span>
      `;

      const actions = document.createElement('div');
      actions.className = 'shop-boost-actions';

      const buyBtn = document.createElement('button');
      buyBtn.type = 'button';
      buyBtn.className = 'btn btn-sm btn-primary';
      buyBtn.dataset.buyBoost = id;
      buyBtn.textContent = `Buy (${info.price})`;

      const useBtn = document.createElement('button');
      useBtn.type = 'button';
      useBtn.className = 'btn btn-sm btn-success';
      useBtn.dataset.useBoost = id;
      useBtn.disabled = owned <= 0;
      useBtn.textContent = 'Use';

      actions.append(buyBtn, useBtn);
      row.append(left, actions);
      list.appendChild(row);
    }

    container.appendChild(list);
  }
}

export default ShopManager;
