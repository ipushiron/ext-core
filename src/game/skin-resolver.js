import { CONFIG_BASE_URL, CONFIG_VERSION } from '../protocol/master-client.js';

const CUSTOM_SKIN_BASE =
  'https://configs.agario.miniclippt.com/live/custom_skins/';
const FALLBACK_SKIN_BASE =
  'https://raw.githubusercontent.com/Yahnych/vanilla_skins/master/agar/';

/** Exact set of local PNG skin base names bundled under public/skins/. */
export const LOCAL_SKINS = new Set([
  '2ch.hk',
  '4chan',
  '8',
  '8ch',
  '9gag',
  'argentina',
  'australia',
  'austria',
  'ayy lmao',
  'bait',
  'bangladesh',
  'belgium',
  'bosnia',
  'botswana',
  'brazil',
  'bulgaria',
  'byzantium',
  'cambodia',
  'canada',
  'chile',
  'china',
  'cia',
  'confederate',
  'croatia',
  'denmark',
  'doge',
  'ea',
  'earth',
  'estonia',
  'european union',
  'facepunch',
  'feminism',
  'finland',
  'france',
  'french kingdom',
  'german empire',
  'germany',
  'greece',
  'hitler',
  'hong kong',
  'hungary',
  'imperial japan',
  'india',
  'indiana',
  'indonesia',
  'iran',
  'iraq',
  'ireland',
  'irs',
  'isis',
  'italy',
  'jamaica',
  'japan',
  'kc',
  'latvia',
  'lithuania',
  'luxembourg',
  'maldivas',
  'mars',
  'matriarchy',
  "m'blob",
  'mexico',
  'moon',
  'nasa',
  'nazi',
  'netherlands',
  'nigeria',
  'north korea',
  'norway',
  'obama',
  'origin',
  'pakistan',
  'patriarchy',
  'peru',
  'pewdiepie',
  'piccolo',
  'pokerface',
  'poland',
  'portugal',
  'prodota',
  'prussia',
  'qing dynasty',
  'quebec',
  'queen',
  'receita federal',
  'reddit',
  'romania',
  'russia',
  'sanik',
  'satanist',
  'scotland',
  'sealand',
  'sir',
  'somalia',
  'south korea',
  'spain',
  'stalin',
  'steam',
  'stussy',
  'sweden',
  'switzerland',
  'taiwan',
  'texas',
  'thailand',
  'tsarist russia',
  'tumblr',
  'turkey',
  'ukraine',
  'united kingdom',
  'usa',
  'ussr',
  'vinesauce',
  'wojak',
  'yaranaika',
]);

function normalizeColor(rawColor) {
  if (!rawColor) return null;
  const str = String(rawColor).trim();
  if (/^#[0-9a-f]{6}$/i.test(str)) return str;
  if (/^0x[0-9a-f]{6}$/i.test(str)) return `#${str.slice(2, 8)}`;
  const num = Number(str);
  if (Number.isFinite(num) && num >= 0) {
    return `#${(num & 0xffffff).toString(16).padStart(6, '0')}`;
  }
  return null;
}

function localSkinPath(name) {
  if (!name || typeof name !== 'string') return null;
  const key = name.trim().toLowerCase();
  if (!LOCAL_SKINS.has(key)) return null;
  return `skins/${encodeURIComponent(key)}.png`;
}

function extractFilenameStem(pathOrFile) {
  if (!pathOrFile || typeof pathOrFile !== 'string') return '';
  const file = pathOrFile.split('/').pop().split('?')[0];
  return file.replace(/\.png$/i, '').toLowerCase();
}

export function buildFallbackSkinUrl(url) {
  if (!url || !url.includes('configs-web.agario.miniclippt')) return null;
  const file = url.split('/').pop().split('?')[0];
  return file ? `${FALLBACK_SKIN_BASE}${file}` : null;
}

/**
 * Resolves skin image URLs for both in-game cells and shop/profile UI.
 * Always prefers bundled local files under public/skins/ when available,
 * then falls back to GameConfiguration CDN paths and vanilla skin mirrors.
 */
export class SkinResolver {
  constructor() {
    this.configId = null;
    this.equippableSkins = new Map(); // key: '%name' -> { image, color, productId }
    this.spineSkins = new Map(); // key: 'skin_name' -> spineFileName
    this.replacedUrls = new Map();
  }

  indexConfiguration(configuration, configId) {
    if (configId) this.configId = String(configId);
    const gameConfig = configuration?.gameConfig || configuration;
    if (!gameConfig || typeof gameConfig !== 'object') return;

    this.equippableSkins.clear();
    const skins = gameConfig['Gameplay - Equippable Skins'];
    if (Array.isArray(skins)) {
      for (const skin of skins) {
        if (!skin || typeof skin.productId !== 'string' || skin.image === 'uses_spine') {
          continue;
        }
        const key = skin.productId.startsWith('skin_')
          ? `%${skin.productId.slice(5)}`
          : skin.productId;
        this.equippableSkins.set(key, {
          productId: skin.productId,
          image: skin.image,
          color: normalizeColor(skin.cellColor),
        });
      }
    }

    this.spineSkins.clear();
    const spines = gameConfig['Visual - Prod. Spine Animations'];
    if (Array.isArray(spines)) {
      for (const spine of spines) {
        if (
          spine &&
          typeof spine.productId === 'string' &&
          spine.spineAnimationName === 'Level_1' &&
          spine.spineFileName
        ) {
          this.spineSkins.set(spine.productId, spine.spineFileName);
        }
      }
    }
  }

  markFallback(originalUrl, fallbackUrl) {
    if (originalUrl && fallbackUrl) {
      this.replacedUrls.set(originalUrl, fallbackUrl);
    }
  }

  /**
   * Resolve a productId (e.g. 'skin_doge', 'custom_123') or protocol skin token
   * (e.g. '%doge', ':https://...') into { url, fallbackUrl, color }.
   */
  resolveProductSkin(rawSkinOrProductId) {
    if (!rawSkinOrProductId || typeof rawSkinOrProductId !== 'string') return null;
    const raw = rawSkinOrProductId.trim();
    if (!raw) return null;

    if (raw.startsWith(':')) {
      return { url: raw.slice(1), fallbackUrl: null, color: null };
    }

    const productId = raw.startsWith('%') ? `skin_${raw.slice(1)}` : raw;
    const shortName = raw.replace(/^(?:%|skin_)/, '');

    // 1. Prefer local bundled skin under public/skins/ if it exists.
    const localDirect = localSkinPath(shortName);
    const key = productId.startsWith('skin_') ? `%${productId.slice(5)}` : productId;
    const entry = this.equippableSkins.get(key);
    if (localDirect) {
      return {
        url: localDirect,
        fallbackUrl: null,
        color: entry?.color || null,
      };
    }

    // 2. Custom user-created skins.
    if (productId.includes('custom_')) {
      const cleanId = productId.replace(/^%/, '');
      return {
        url: `${CUSTOM_SKIN_BASE}${cleanId}.png`,
        fallbackUrl: null,
        color: null,
      };
    }

    // 3. Equippable skins from GameConfiguration.
    if (entry?.image) {
      const localFromImage = localSkinPath(extractFilenameStem(entry.image));
      if (localFromImage) {
        return {
          url: localFromImage,
          fallbackUrl: null,
          color: entry.color,
        };
      }
      if (this.configId) {
        const primary = `${CONFIG_BASE_URL}${CONFIG_VERSION}/${this.configId}/${entry.image}`;
        const url = this.replacedUrls.get(primary) || primary;
        return {
          url,
          fallbackUrl: buildFallbackSkinUrl(primary),
          color: entry.color,
        };
      }
    }

    // 4. Spine animated skins (Level_1 preview texture).
    const spineFile = this.spineSkins.get(productId);
    if (spineFile && this.configId) {
      const primary = `${CONFIG_BASE_URL}${CONFIG_VERSION}/${this.configId}/${spineFile}.png`;
      const url = this.replacedUrls.get(primary) || primary;
      return {
        url,
        fallbackUrl: buildFallbackSkinUrl(primary),
        color: null,
      };
    }

    // 5. Best-effort fallback before GameConfiguration is loaded.
    if (raw.startsWith('%') && shortName) {
      return {
        url: `${FALLBACK_SKIN_BASE}${encodeURIComponent(shortName)}.png`,
        fallbackUrl: null,
        color: null,
      };
    }

    return null;
  }

  /**
   * Resolve a cell's skin from either its protocol `skin` field or classic nickname.
   * Local public/skins/ files always take priority when present.
   */
  resolveCellSkin(cell) {
    if (!cell) return null;

    if (cell.skin) {
      const resolved = this.resolveProductSkin(cell.skin);
      if (resolved) return resolved;
    }

    const localByName = localSkinPath(cell.name);
    if (localByName) {
      return { url: localByName, fallbackUrl: null, color: null };
    }

    return null;
  }
}

export default SkinResolver;
