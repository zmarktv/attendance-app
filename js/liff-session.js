/* ============================================================================
 * MESATI — Standardized LIFF Session & GAS API Wrapper (window.MesatiSession)
 * Compatible with CONFIG.LIFF_ID and CONFIG.API_URL / CONFIG.GAS_API_URL
 * ============================================================================ */
(function (global) {
  'use strict';

  let liffInitPromise = null;

  function getConfig() {
    if (global.APP_CONFIG) return global.APP_CONFIG;
    if (typeof CONFIG !== 'undefined') return CONFIG;
    return {};
  }

  function getLiffId() {
    const cfg = getConfig();
    if (cfg.LIFF_ID) return cfg.LIFF_ID;
    if (typeof LIFF_ID !== 'undefined') return LIFF_ID;
    return '';
  }

  function getApiUrl() {
    const cfg = getConfig();
    if (cfg.API_URL) return cfg.API_URL;
    if (cfg.GAS_API_URL) return cfg.GAS_API_URL;
    if (typeof API_URL !== 'undefined') return API_URL;
    return '';
  }

  async function fetchWithTimeout(url, fetchOptions, timeoutMs) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    let timer = null;
    if (controller && timeoutMs > 0) {
      timer = setTimeout(function () {
        controller.abort();
      }, timeoutMs);
    }

    try {
      const opts = Object.assign({}, fetchOptions || {});
      if (controller) opts.signal = controller.signal;
      const res = await fetch(url, opts);
      if (!res.ok) {
        throw new Error('เซิร์ฟเวอร์ตอบกลับผิดพลาด (HTTP ' + res.status + ')');
      }
      const text = await res.text();
      try {
        return JSON.parse(text);
      } catch (_) {
        throw new Error('ไม่สามารถอ่านข้อมูล JSON จากเซิร์ฟเวอร์ได้');
      }
    } catch (err) {
      if (err && err.name === 'AbortError') {
        throw new Error('การเชื่อมต่อใช้เวลานานเกินไป กรุณาลองใหม่อีกครั้ง');
      }
      throw err;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function apiGet(params, options) {
    const apiUrl = getApiUrl();
    if (!apiUrl) {
      throw new Error('ไม่พบ API_URL ในไฟล์ config.js');
    }

    const opts = options || {};
    const timeoutMs = typeof opts.timeoutMs === 'number' ? opts.timeoutMs : 20000;
    const retries = typeof opts.retries === 'number' ? opts.retries : 1;

    const search = new URLSearchParams();
    if (params && typeof params === 'object') {
      Object.keys(params).forEach(function (key) {
        const val = params[key];
        if (val !== undefined && val !== null && val !== '') {
          search.append(key, String(val));
        }
      });
    }

    const qs = search.toString();
    const url = qs ? (apiUrl + (apiUrl.indexOf('?') === -1 ? '?' : '&') + qs) : apiUrl;

    let lastError = null;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        return await fetchWithTimeout(url, { method: 'GET' }, timeoutMs);
      } catch (err) {
        lastError = err;
        if (attempt < retries) {
          await new Promise(function (r) { setTimeout(r, 600); });
        }
      }
    }
    throw lastError;
  }

  async function apiPost(payload, options) {
    const apiUrl = getApiUrl();
    if (!apiUrl) {
      throw new Error('ไม่พบ API_URL ในไฟล์ config.js');
    }

    const opts = options || {};
    const timeoutMs = typeof opts.timeoutMs === 'number' ? opts.timeoutMs : 25000;

    // Deliberately omit Content-Type: application/json so GAS Web App avoids CORS preflight
    return fetchWithTimeout(
      apiUrl,
      {
        method: 'POST',
        body: JSON.stringify(payload || {})
      },
      timeoutMs
    );
  }

  function getDevFallbackUserId() {
    try {
      const qs = new URLSearchParams(global.location.search || '');
      const fromUrl = qs.get('devUserId');
      if (fromUrl) return fromUrl;
      return global.localStorage ? global.localStorage.getItem('mesati_dev_user_id') : null;
    } catch (_) {
      return null;
    }
  }

  async function ensureLiffReady(liffId) {
    if (!global.liff) {
      throw new Error('ไม่พบ LINE LIFF SDK ในหน้านี้');
    }
    if (!liffInitPromise) {
      liffInitPromise = global.liff.init({ liffId: liffId }).catch(function (err) {
        liffInitPromise = null;
        throw err;
      });
    }
    await liffInitPromise;
  }

  async function init(options) {
    const opts = options || {};
    const requireRegistered = Boolean(opts.requireRegistered);
    const redirectUrl = opts.redirectUrl || 'index.html';
    const branch = opts.branch || '';
    const fetchUserInfo = opts.fetchUserInfo !== false;
    const loginIfNeeded = opts.loginIfNeeded !== false;

    const liffId = getLiffId();
    let userId = null;
    let profile = null;
    let isInClient = false;

    try {
      if (!global.liff) {
        throw new Error('LIFF_SDK_MISSING');
      }
      await ensureLiffReady(liffId);
      isInClient = typeof global.liff.isInClient === 'function' ? Boolean(global.liff.isInClient()) : false;

      if (!global.liff.isLoggedIn()) {
        const devUserId = getDevFallbackUserId();
        if (devUserId) {
          userId = devUserId;
          profile = { userId: devUserId, displayName: 'Dev User', pictureUrl: '' };
        } else if (loginIfNeeded) {
          global.liff.login({ redirectUri: global.location.href });
          return {
            userId: null,
            profile: null,
            emp: null,
            status: 'login_redirect',
            isInClient: isInClient,
            redirecting: true
          };
        } else {
          return {
            userId: null,
            profile: null,
            emp: null,
            status: 'logged_out',
            isInClient: isInClient,
            redirecting: false
          };
        }
      } else {
        profile = await global.liff.getProfile();
        userId = profile && profile.userId ? profile.userId : null;
      }
    } catch (err) {
      const devUserId = getDevFallbackUserId();
      if (devUserId) {
        userId = devUserId;
        profile = { userId: devUserId, displayName: 'Dev User', pictureUrl: '' };
        isInClient = false;
      } else {
        const msg = err && err.message === 'LIFF_SDK_MISSING'
          ? 'กรุณาเปิดหน้านี้ผ่านแอป LINE เพื่อเข้าสู่ระบบ'
          : ('ไม่สามารถเชื่อมต่อ LINE LIFF ได้: ' + (err && err.message ? err.message : 'Unknown error'));
        throw new Error(msg);
      }
    }

    if (!fetchUserInfo || !userId) {
      return {
        userId: userId,
        profile: profile,
        emp: null,
        status: userId ? 'ok' : 'anonymous',
        isInClient: isInClient,
        redirecting: false
      };
    }

    const params = { action: 'getUserInfo', userId: userId };
    if (branch) params.branch = branch;

    const data = await apiGet(params);
    const status = data && data.status ? data.status : (data && data.emp ? 'registered' : 'unregistered');
    const emp = data && data.emp ? data.emp : null;

    if (requireRegistered && (status === 'unregistered' || !emp)) {
      global.location.replace(redirectUrl);
      return {
        userId: userId,
        profile: profile,
        emp: null,
        status: 'unregistered',
        isInClient: isInClient,
        raw: data,
        redirecting: true
      };
    }

    return {
      userId: userId,
      profile: profile,
      emp: emp,
      status: status,
      stats: data && data.stats ? data.stats : null,
      geofence: data && data.geofence ? data.geofence : null,
      isInClient: isInClient,
      raw: data,
      redirecting: false
    };
  }

  global.MesatiSession = {
    init: init,
    apiGet: apiGet,
    apiPost: apiPost,
    getApiUrl: getApiUrl,
    getLiffId: getLiffId
  };
})(window);
