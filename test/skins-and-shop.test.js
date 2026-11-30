import test from 'node:test';
import assert from 'node:assert/strict';

import { SkinResolver } from '../src/game/skin-resolver.js';
import { ShopManager } from '../src/features/shop-manager.js';
import {
  MOBILE_DATA_OPCODE,
  MobileMessageType,
  createActivateBoostPacket,
  createSkinSelectPacket,
  createSoftPurchasePacket,
  createTimedEventPacket,
} from '../src/protocol/account-protocol.js';
import { decodeMobileMessage } from '../src/protocol/protobuf.js';

test('SkinResolver prefers bundled public/skins/ files over remote CDN URLs', () => {
  const resolver = new SkinResolver();
  resolver.indexConfiguration(
    {
      gameConfig: {
        'Gameplay - Equippable Skins': [
          { productId: 'skin_doge', image: 'doge_remote.png', cellColor: '0xffcc00' },
          { productId: 'skin_kraken', image: 'kraken.png', cellColor: '0x112233' },
        ],
        'Visual - Prod. Spine Animations': [
          {
            productId: 'skin_dragon',
            spineAnimationName: 'Level_1',
            spineFileName: 'dragon_lv1',
          },
        ],
      },
    },
    '10934',
  );

  // Local skin matches by %token, productId, and nickname
  const dogeByToken = resolver.resolveCellSkin({ skin: '%doge', name: '' });
  assert.equal(dogeByToken.url, 'skins/doge.png');
  assert.equal(dogeByToken.color, '#ffcc00');

  const dogeByNick = resolver.resolveCellSkin({ skin: null, name: 'Doge' });
  assert.equal(dogeByNick.url, 'skins/doge.png');

  // Non-local equippable skin resolves to CDN + mirror fallback
  const kraken = resolver.resolveCellSkin({ skin: '%kraken', name: 'Player' });
  assert.equal(
    kraken.url,
    'https://configs-web.agario.miniclippt.com/live/v15/10934/kraken.png',
  );
  assert.equal(
    kraken.fallbackUrl,
    'https://raw.githubusercontent.com/Yahnych/vanilla_skins/master/agar/kraken.png',
  );
  assert.equal(kraken.color, '#112233');

  // Marking fallback switches future lookups directly to the fallback URL
  resolver.markFallback(kraken.url, kraken.fallbackUrl);
  assert.equal(resolver.resolveProductSkin('skin_kraken').url, kraken.fallbackUrl);

  // Spine skin and custom skin
  const dragon = resolver.resolveProductSkin('skin_dragon');
  assert.equal(
    dragon.url,
    'https://configs-web.agario.miniclippt.com/live/v15/10934/dragon_lv1.png',
  );
  const custom = resolver.resolveProductSkin('custom_999');
  assert.equal(
    custom.url,
    'https://configs.agario.miniclippt.com/live/custom_skins/custom_999.png',
  );
});

test('Phase 2 shop and boost packets encode/decode cleanly', () => {
  const decodePacket = (buf) => {
    const bytes = new Uint8Array(buf);
    assert.equal(bytes[0], MOBILE_DATA_OPCODE);
    return decodeMobileMessage(bytes.slice(1)).uncompressedData;
  };

  const freeCoins = decodePacket(createTimedEventPacket('hourlyBonus'));
  assert.equal(freeCoins.type, MobileMessageType.ActivateTimedEventRequest);
  assert.equal(freeCoins.activateTimedEventRequestField.eventId, 'hourlyBonus');

  const purchase = decodePacket(createSoftPurchasePacket('1_mass_boost_3x_1h'));
  assert.equal(purchase.type, MobileMessageType.SoftPurchaseRequest);
  assert.equal(purchase.softPurchaseRequestField.purchaseId, '1_mass_boost_3x_1h');

  const equip = decodePacket(createSkinSelectPacket('skin_doge'));
  assert.equal(equip.type, MobileMessageType.UpdateUserSettingsRequest);
  assert.equal(
    equip.updateUserSettingsRequestField.userSettingsUpdates[0].valueString,
    'skin_doge',
  );

  const boost = decodePacket(createActivateBoostPacket('xp_boost_3x_24h'));
  assert.equal(boost.type, MobileMessageType.ActivateBoostRequest);
  assert.equal(boost.activateBoostRequestField.productId, 'xp_boost_3x_24h');
});

test('ShopManager processes LoginResponse, purchases, skin equip, and boosts offline', () => {
  const sentPackets = [];
  const resolver = new SkinResolver();
  const updates = [];
  const manager = new ShopManager({
    sendPacket: (pkt) => {
      sentPackets.push(pkt);
      return true;
    },
    masterClient: { gameConfig: {} },
    skinResolver: resolver,
    onAccountUpdate: (partial) => updates.push(partial),
  });

  manager.handleMobileMessage({
    type: MobileMessageType.LoginResponse,
    loginResponseField: {
      userInfo: { level: 12, xp: 400 },
      userWallet: [
        { type: 1, productId: 'coin', amount: 1500 },
        { type: 1, productId: 'dna', amount: 250 },
        { type: 2, productId: 'mass_boost_3x_1h', amount: 2 },
        { type: 3, productId: 'skin_doge', amount: 1 },
      ],
      userBoosts: [{ productId: 'xp_boost_2x_1h', expiresInSeconds: 1800 }],
      userSettings: [{ key: 1, type: 1, valueString: 'skin_doge' }],
    },
  });

  assert.equal(manager.state.loggedIn, true);
  assert.equal(manager.state.coins, 1500);
  assert.equal(manager.state.dna, 250);
  assert.equal(manager.state.boosts.mass_boost_3x_1h, 2);
  assert.equal(manager.state.ownedSkins.get('skin_doge').url, 'skins/doge.png');
  assert.equal(manager.state.equippedSkinProductId, 'skin_doge');
  assert.equal(manager.state.equippedSkinUrl, 'skins/doge.png');
  assert.equal(manager.state.activeXpBoost.productId, 'xp_boost_2x_1h');

  assert.equal(manager.claimFreeCoins(), true);
  assert.equal(manager.buyShopItem('1_xp_boost_3x_1h'), true);
  assert.equal(manager.activateBoost('mass_boost_3x_1h'), true);
  assert.equal(manager.equipSkin('skin_doge'), true);
  assert.equal(sentPackets.length, 4);
});
