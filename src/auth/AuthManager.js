import EnvConfig from '../config/environment.js';
import { AuthRealm } from '../protocol/account-protocol.js';
import AccountSession, {
  credentialsFromFacebook,
  credentialsFromGoogle,
} from './AccountSession.js';

const STORAGE_KEY = 'ext_core_auth_v1';

function loadScriptOnce(id, src) {
  return new Promise((resolve, reject) => {
    if (document.getElementById(id)) {
      resolve();
      return;
    }
    const script = document.createElement('script');
    script.id = id;
    script.async = true;
    script.defer = true;
    script.src = src;
    script.onload = () => resolve();
    script.onerror = (err) => reject(err);
    document.head.appendChild(script);
  });
}

/**
 * Manages Facebook (realm 2) and Google (realm 4) sessions with expiry tracking,
 * refresh, and clean logout invalidation.
 */
export class AuthManager {
  constructor({ onAuthChange = () => {}, onProfileUpdate = () => {} } = {}) {
    this.onAuthChange = onAuthChange;
    this.onProfileUpdate = onProfileUpdate;
    this.activeProvider = null;
    this.profile = {
      name: 'Guest',
      picture: 'mc/img/profilepic_guest.png',
      level: 1,
      xp: 0,
      xpNeeded: 50,
      coins: 0,
      loggedIn: false,
    };
    this.fbReady = false;
    this.googleAuth = null;
    this.fbGeneration = 0;

    this.sessions = {
      facebook: new AccountSession({
        provider: 'facebook',
        realm: AuthRealm.Facebook,
        refresh: () => this.refreshFacebook(),
      }),
      google: new AccountSession({
        provider: 'google',
        realm: AuthRealm.Google,
        refresh: () => this.refreshGoogle(),
      }),
    };

    this.restoreCachedSession();
  }

  get activeSession() {
    return this.activeProvider ? this.sessions[this.activeProvider] : null;
  }

  restoreCachedSession() {
    try {
      const raw = window.localStorage?.getItem(STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (saved.profile) {
        this.profile = { ...this.profile, ...saved.profile };
      }
      if (saved.provider === 'facebook' && saved.credentials) {
        if (this.sessions.facebook.update(saved.credentials)) {
          this.activeProvider = 'facebook';
          this.profile.loggedIn = true;
        }
      } else if (saved.provider === 'google' && saved.credentials) {
        if (this.sessions.google.update(saved.credentials)) {
          this.activeProvider = 'google';
          this.profile.loggedIn = true;
        }
      }
    } catch {
      // Ignore corrupt cache.
    }
  }

  persistSession() {
    try {
      const session = this.activeSession;
      const creds = session?.usableCredentials();
      if (!this.activeProvider || !creds) {
        window.localStorage?.removeItem(STORAGE_KEY);
        return;
      }
      window.localStorage?.setItem(
        STORAGE_KEY,
        JSON.stringify({
          provider: this.activeProvider,
          credentials: { token: creds.token, expiresAt: creds.expiresAt },
          profile: this.profile,
        }),
      );
    } catch {
      // Ignore storage errors.
    }
  }

  initSDKs() {
    this.initFacebookSDK().catch((err) =>
      console.warn('[Auth] Facebook SDK init skipped:', err?.message || err),
    );
    this.initGoogleSDK().catch((err) =>
      console.warn('[Auth] Google SDK init skipped:', err?.message || err),
    );
  }

  async initFacebookSDK() {
    const initFB = () => {
      if (!window.FB || this.fbReady) return;
      this.fbReady = true;
      window.FB.init({
        appId: EnvConfig.fb_app_id,
        cookie: true,
        xfbml: false,
        status: true,
        version: EnvConfig.fb_sdk_version,
      });
      window.FB.Event?.subscribe('auth.statusChange', (response) => {
        if (this.activeProvider === 'facebook' && response?.authResponse) {
          this.applyFacebookResponse(response);
        }
      });
      if (this.activeProvider === 'facebook') {
        const generation = this.fbGeneration;
        window.FB.getLoginStatus((response) => {
          if (this.fbGeneration !== generation) return;
          if (response?.authResponse) {
            this.applyFacebookResponse(response);
          } else if (response?.status === 'not_authorized') {
            this.logout();
          }
        }, true);
      }
    };

    if (window.FB) {
      initFB();
      return;
    }
    window.fbAsyncInit = initFB;
    await loadScriptOnce('facebook-jssdk', 'https://connect.facebook.net/en_US/sdk.js');
    if (window.FB) initFB();
  }

  async initGoogleSDK() {
    const setupAuth2 = () =>
      new Promise((resolve) => {
        window.gapi.load('auth2', () => {
          const auth2 = window.gapi.auth2.init({
            client_id: EnvConfig.google_client_id,
            cookiepolicy: 'single_host_origin',
            scope: 'profile email',
          });
          this.googleAuth = auth2;
          auth2.isSignedIn.listen((signedIn) => {
            if (!signedIn && this.activeProvider === 'google') {
              this.clearLocalState();
            }
          });
          auth2.currentUser.listen((user) => {
            if (user?.isSignedIn?.()) {
              this.applyGoogleUser(user);
            }
          });
          if (auth2.isSignedIn.get()) {
            this.applyGoogleUser(auth2.currentUser.get());
          }
          resolve();
        });
      });

    if (window.gapi) {
      await setupAuth2();
      return;
    }
    await loadScriptOnce('google-platform-js', 'https://apis.google.com/js/api:client.js');
    if (window.gapi) await setupAuth2();
  }

  applyFacebookResponse(response) {
    const creds = credentialsFromFacebook(response);
    if (!creds) return false;
    this.activeProvider = 'facebook';
    this.sessions.google.clear();
    this.sessions.facebook.update(creds);
    this.profile.loggedIn = true;
    this.persistSession();
    this.onAuthChange(this.snapshot());

    if (window.FB) {
      window.FB.api('/me', { fields: 'name,picture.width(180).height(180)' }, (me) => {
        if (!me || me.error || this.activeProvider !== 'facebook') return;
        if (me.name) this.profile.name = me.name;
        if (me.picture?.data?.url) this.profile.picture = me.picture.data.url;
        this.persistSession();
        this.onProfileUpdate(this.profile);
      });
    }
    return true;
  }

  applyGoogleUser(user) {
    const creds = credentialsFromGoogle(user?.getAuthResponse?.(true));
    if (!creds) return false;
    this.activeProvider = 'google';
    this.sessions.facebook.clear();
    this.sessions.google.update(creds);
    this.profile.loggedIn = true;
    const basic = user?.getBasicProfile?.();
    if (basic) {
      this.profile.name = basic.getName() || this.profile.name;
      this.profile.picture = basic.getImageUrl() || this.profile.picture;
    }
    this.persistSession();
    this.onProfileUpdate(this.profile);
    this.onAuthChange(this.snapshot());
    return true;
  }

  async loginWithFacebook() {
    await this.initFacebookSDK();
    if (!window.FB) {
      throw new Error('Facebook SDK is not available (may be blocked by an extension).');
    }
    const generation = ++this.fbGeneration;
    return new Promise((resolve, reject) => {
      window.FB.login(
        (response) => {
          if (this.fbGeneration !== generation) {
            resolve(false);
            return;
          }
          if (response?.authResponse && this.applyFacebookResponse(response)) {
            resolve(true);
          } else {
            reject(new Error('Facebook login cancelled or failed.'));
          }
        },
        { scope: 'public_profile, email' },
      );
    });
  }

  async loginWithGoogle() {
    await this.initGoogleSDK();
    if (!this.googleAuth) {
      throw new Error('Google Sign-In SDK is not available.');
    }
    const user = await this.googleAuth.signIn();
    return this.applyGoogleUser(user);
  }

  refreshFacebook() {
    if (!window.FB) return Promise.resolve(null);
    return new Promise((resolve) => {
      window.FB.getLoginStatus((response) => {
        if (response?.authResponse) {
          resolve(credentialsFromFacebook(response));
        } else if (response?.status === 'not_authorized') {
          resolve(null);
        } else {
          resolve(this.sessions.facebook.usableCredentials());
        }
      }, true);
    });
  }

  async refreshGoogle() {
    const user = this.googleAuth?.currentUser?.get?.();
    if (!user || !user.isSignedIn?.()) return null;
    const authResponse = await user.reloadAuthResponse();
    return credentialsFromGoogle(authResponse);
  }

  async getValidCredentials(options) {
    const session = this.activeSession;
    if (!session) return null;
    const creds = await session.getValidCredentials(options);
    if (creds) {
      this.persistSession();
    }
    return creds;
  }

  invalidateActiveCredentials() {
    this.activeSession?.invalidate();
  }

  updateFromServerUserInfo(userInfo, wallet = []) {
    if (!userInfo) return;
    if (userInfo.displayName) this.profile.name = userInfo.displayName;
    if (userInfo.level !== undefined) this.profile.level = Number(userInfo.level) || 1;
    if (userInfo.xp !== undefined) this.profile.xp = Number(userInfo.xp) || 0;
    if (userInfo.realmInfo?.avatarUrl) {
      this.profile.picture = userInfo.realmInfo.avatarUrl;
    }
    const coinItem = wallet.find((item) => item.productId === 'coins' || item.type === 1);
    if (coinItem) {
      this.profile.coins = Number(coinItem.amount) || 0;
    }
    this.profile.loggedIn = true;
    this.persistSession();
    this.onProfileUpdate(this.profile);
  }

  clearLocalState() {
    this.fbGeneration++;
    this.activeProvider = null;
    this.sessions.facebook.clear();
    this.sessions.google.clear();
    this.profile = {
      name: 'Guest',
      picture: 'mc/img/profilepic_guest.png',
      level: 1,
      xp: 0,
      xpNeeded: 50,
      coins: 0,
      loggedIn: false,
    };
    this.persistSession();
    this.onProfileUpdate(this.profile);
    this.onAuthChange(this.snapshot());
  }

  logout() {
    const previous = this.activeProvider;
    this.clearLocalState();
    if (previous === 'facebook' && window.FB) {
      try {
        window.FB.logout(() => {});
      } catch {
        // Ignore SDK errors on logout.
      }
    } else if (previous === 'google' && this.googleAuth) {
      try {
        this.googleAuth.signOut();
      } catch {
        // Ignore SDK errors on logout.
      }
    }
  }

  snapshot() {
    return Object.freeze({
      activeProvider: this.activeProvider,
      loggedIn: this.profile.loggedIn,
      facebook: this.sessions.facebook.snapshot(),
      google: this.sessions.google.snapshot(),
    });
  }
}

export default AuthManager;
