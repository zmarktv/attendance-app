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

  function isRetryableGasJsonError_(parsed) {
    if (!parsed || typeof parsed !== 'object') return false;
    if (parsed.status !== 'error' && parsed.success !== false) return false;
    const msg = String(parsed.message || parsed.error || '').toLowerCase();
    return (
      msg.indexOf('lock') !== -1 ||
      msg.indexOf('simultaneous') !== -1 ||
      msg.indexOf('concurrent') !== -1 ||
      msg.indexOf('too many times') !== -1 ||
      msg.indexOf('service invoked too many') !== -1 ||
      msg.indexOf('exceeded maximum execution time') !== -1
    );
  }

  async function fetchWithRetry(url, options, maxRetries, delayMs) {
    const opts = Object.assign({}, options || {});
    const retries = typeof maxRetries === 'number' ? maxRetries : 2;
    const retryDelay = typeof delayMs === 'number' ? delayMs : 1500;
    const timeoutMs = typeof opts.timeoutMs === 'number' ? opts.timeoutMs : 25000;
    const onRetry = typeof opts.onRetry === 'function' ? opts.onRetry : null;
    const silentRetry = Boolean(opts.silentRetry);

    const fetchOpts = Object.assign({}, opts);
    delete fetchOpts.timeoutMs;
    delete fetchOpts.onRetry;
    delete fetchOpts.silentRetry;
    delete fetchOpts.retries;

    let lastError = null;
    let retryToast = null;

    for (let attempt = 0; attempt <= retries; attempt++) {
      if (attempt > 0) {
        const retryMsg = 'ระบบกำลังประมวลผล ลองใหม่อัตโนมัติ (ครั้งที่ ' + attempt + '/' + retries + ')...';
        if (onRetry) {
          try { onRetry(attempt, retries, retryMsg); } catch (_) {}
        }
        if (!silentRetry && global.MesatiUI && typeof global.MesatiUI.showToast === 'function') {
          if (retryToast && typeof retryToast.close === 'function') retryToast.close();
          retryToast = global.MesatiUI.showToast(retryMsg, 'loading', retryDelay + 2000);
        }
        await new Promise(function (resolve) { setTimeout(resolve, retryDelay); });
      }

      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      let timer = null;
      if (controller && timeoutMs > 0) {
        timer = setTimeout(function () {
          controller.abort();
        }, timeoutMs);
      }

      try {
        const callOpts = Object.assign({}, fetchOpts);
        if (controller) callOpts.signal = controller.signal;
        const res = await fetch(url, callOpts);

        if (res.status >= 500 || res.status === 429) {
          const serverErr = new Error('เซิร์ฟเวอร์กำลังยุ่ง (HTTP ' + res.status + ')');
          serverErr.retryable = true;
          throw serverErr;
        }
        if (!res.ok) {
          const httpErr = new Error('เซิร์ฟเวอร์ตอบกลับผิดพลาด (HTTP ' + res.status + ')');
          httpErr.retryable = false;
          throw httpErr;
        }

        const text = await res.text();
        let parsed;
        try {
          parsed = JSON.parse(text);
        } catch (_) {
          // GAS concurrent / rate-limit errors often return an HTML page instead of JSON
          const parseErr = new Error('เซิร์ฟเวอร์กำลังประมวลผลคำขอจำนวนมาก กรุณารอสักครู่');
          parseErr.retryable = true;
          throw parseErr;
        }

        if (attempt < retries && isRetryableGasJsonError_(parsed)) {
          const gasErr = new Error(parsed.message || 'เซิร์ฟเวอร์กำลังประมวลผล');
          gasErr.retryable = true;
          throw gasErr;
        }

        if (retryToast && typeof retryToast.close === 'function') retryToast.close();
        return parsed;
      } catch (err) {
        if (err && err.name === 'AbortError') {
          lastError = new Error('การเชื่อมต่อใช้เวลานานเกินไป กรุณาลองใหม่อีกครั้ง');
          lastError.retryable = true;
        } else {
          lastError = err;
        }

        const shouldRetry = attempt < retries && (lastError.retryable !== false);
        if (!shouldRetry) {
          if (retryToast && typeof retryToast.close === 'function') retryToast.close();
          throw lastError;
        }
      } finally {
        if (timer) clearTimeout(timer);
      }
    }

    if (retryToast && typeof retryToast.close === 'function') retryToast.close();
    throw lastError;
  }

  function getLiffIdToken_() {
    try {
      if (global.liff && typeof global.liff.isLoggedIn === 'function' && global.liff.isLoggedIn() && typeof global.liff.getIDToken === 'function') {
        return global.liff.getIDToken() || '';
      }
    } catch (_) {}
    return '';
  }

  function genRequestUuid_() {
    try {
      if (global.crypto && typeof global.crypto.randomUUID === 'function') {
        return global.crypto.randomUUID();
      }
    } catch (_) {}
    return 'req-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }

  const IDEMPOTENT_WRITE_ACTIONS_ = {
    checkin: true,
    leaderSelfCheckin: true,
    submitLeave: true,
    submitCorrection: true,
    submitRequest: true
  };

  async function apiGet(params, options) {
    const apiUrl = getApiUrl();
    if (!apiUrl) {
      throw new Error('ไม่พบ API_URL ในไฟล์ config.js');
    }

    const opts = options || {};
    const timeoutMs = typeof opts.timeoutMs === 'number' ? opts.timeoutMs : 20000;
    const retries = typeof opts.retries === 'number' ? opts.retries : 2;
    const delayMs = typeof opts.delayMs === 'number' ? opts.delayMs : 1500;

    const search = new URLSearchParams();
    const pObj = params && typeof params === 'object' ? params : {};
    Object.keys(pObj).forEach(function (key) {
      const val = pObj[key];
      if (val !== undefined && val !== null && val !== '') {
        search.append(key, String(val));
      }
    });

    if (!pObj.adminToken && !pObj.idToken && (pObj.userId || pObj.lineUserId)) {
      const idTok = getLiffIdToken_();
      if (idTok && (apiUrl.length + search.toString().length + idTok.length) < 1900) {
        search.append('idToken', idTok);
      }
    }

    const qs = search.toString();
    const url = qs ? (apiUrl + (apiUrl.indexOf('?') === -1 ? '?' : '&') + qs) : apiUrl;

    return fetchWithRetry(
      url,
      {
        method: 'GET',
        timeoutMs: timeoutMs,
        onRetry: opts.onRetry,
        silentRetry: opts.silentRetry
      },
      retries,
      delayMs
    );
  }

  async function apiPost(payload, options) {
    const apiUrl = getApiUrl();
    if (!apiUrl) {
      throw new Error('ไม่พบ API_URL ในไฟล์ config.js');
    }

    const opts = options || {};
    const timeoutMs = typeof opts.timeoutMs === 'number' ? opts.timeoutMs : 25000;
    const retries = typeof opts.retries === 'number' ? opts.retries : 2;
    const delayMs = typeof opts.delayMs === 'number' ? opts.delayMs : 1500;

    const body = Object.assign({}, payload || {});
    if (!body.adminToken && !body.idToken && body.action !== 'adminLogin' && body.action !== 'adminLogout') {
      const idTok = getLiffIdToken_();
      if (idTok) body.idToken = idTok;
    }
    if (body.action && IDEMPOTENT_WRITE_ACTIONS_[body.action] && !body.clientRequestId) {
      body.clientRequestId = genRequestUuid_();
    }

    // Deliberately omit Content-Type: application/json so GAS Web App avoids CORS preflight
    return fetchWithRetry(
      apiUrl,
      {
        method: 'POST',
        body: JSON.stringify(body),
        timeoutMs: timeoutMs,
        onRetry: opts.onRetry,
        silentRetry: opts.silentRetry
      },
      retries,
      delayMs
    );
  }

  function getDevFallbackUserId() {
    try {
      const host = String((global.location && global.location.hostname) || '').toLowerCase();
      if (host !== 'localhost' && host !== '127.0.0.1') {
        return null;
      }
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
        let cachedUid = null;
        try { cachedUid = global.sessionStorage ? global.sessionStorage.getItem('mesati_liff_user_id') : null; } catch (_) {}

        if (devUserId) {
          userId = devUserId;
          profile = { userId: devUserId, displayName: 'Dev User', pictureUrl: '' };
        } else if (cachedUid) {
          userId = cachedUid;
          profile = { userId: cachedUid, displayName: '', pictureUrl: '' };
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
        if (userId) {
          try { if (global.sessionStorage) global.sessionStorage.setItem('mesati_liff_user_id', userId); } catch (_) {}
        }
      }
    } catch (err) {
      const devUserId = getDevFallbackUserId();
      let cachedUid = null;
      try { cachedUid = global.sessionStorage ? global.sessionStorage.getItem('mesati_liff_user_id') : null; } catch (_) {}

      if (devUserId) {
        userId = devUserId;
        profile = { userId: devUserId, displayName: 'Dev User', pictureUrl: '' };
        isInClient = false;
      } else if (cachedUid) {
        userId = cachedUid;
        profile = { userId: cachedUid, displayName: '', pictureUrl: '' };
        isInClient = false;
      } else {
        // If opened directly via plain URL inside LINE In-App Browser, bounce into LIFF URL
        const isLineBrowser = /Line\//i.test((global.navigator && global.navigator.userAgent) || '');
        const pageMatch = /\/(leave|wfh|correction|slip|location-qr)\.html$/i.exec(global.location.pathname || '');
        if (isLineBrowser && pageMatch && liffId && loginIfNeeded) {
          const qs = new URLSearchParams(global.location.search || '');
          qs.set('page', pageMatch[1].toLowerCase());
          global.location.replace('https://liff.line.me/' + liffId + '?' + qs.toString());
          return {
            userId: null,
            profile: null,
            emp: null,
            status: 'liff_redirect',
            isInClient: false,
            redirecting: true
          };
        }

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

    if (requireRegistered && status !== 'inactive' && (status === 'unregistered' || !emp)) {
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

  const SESSION_CACHE_KEY = 'mesati_session_cache';
  const SESSION_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
  const PAGE_CACHE_TTL_MS = 30 * 60 * 1000;         // 30 minutes

  function getSessionCache() {
    try {
      const raw = global.localStorage ? global.localStorage.getItem(SESSION_CACHE_KEY) : null;
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || !parsed.userId || !parsed.emp) return null;
      if (parsed.updatedAt && (Date.now() - Number(parsed.updatedAt)) > SESSION_CACHE_TTL_MS) {
        global.localStorage.removeItem(SESSION_CACHE_KEY);
        return null;
      }
      return parsed;
    } catch (_) {
      return null;
    }
  }

  function saveSessionCache(patch) {
    if (!patch || typeof patch !== 'object') return null;
    try {
      const prev = getSessionCache() || {};
      const merged = Object.assign({}, prev, patch, { updatedAt: Date.now() });
      if (merged.userId && merged.emp && global.localStorage) {
        global.localStorage.setItem(SESSION_CACHE_KEY, JSON.stringify(merged));
      }
      return merged;
    } catch (_) {
      return null;
    }
  }

  function clearSessionCache() {
    try {
      if (global.localStorage) global.localStorage.removeItem(SESSION_CACHE_KEY);
    } catch (_) {}
  }

  async function refreshSessionCache(userId, branch) {
    const uid = String(userId || '').trim();
    if (!uid) return null;
    try {
      const params = { action: 'getUserInfo', userId: uid };
      if (branch) params.branch = branch;
      const data = await apiGet(params, { silentRetry: true });
      if (!data || data.status === 'unregistered' || data.status === 'inactive' || !data.emp) {
        clearSessionCache();
        return null;
      }
      const prev = getSessionCache();
      return saveSessionCache({
        userId: uid,
        pictureUrl: (prev && prev.userId === uid && prev.pictureUrl) ? prev.pictureUrl : '',
        emp: data.emp,
        isHybridDay: Boolean(data.isHybridDay),
        hybridDayName: data.hybridDayName || '',
        wfhRequireApproval: data.wfhRequireApproval,
        wfhApprovedToday: data.wfhApprovedToday,
        leaveBalance: data.leaveBalance || (prev && prev.leaveBalance) || null,
        stats: data.stats || null,
        geofence: data.geofence || null
      });
    } catch (_) {
      return null;
    }
  }

  function getPageCache(namespace, userId) {
    const ns = String(namespace || '').trim();
    const uid = String(userId || '').trim();
    if (!ns || !uid || !global.localStorage) return null;
    try {
      const raw = global.localStorage.getItem('mesati_page_' + ns + '_' + uid);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return null;
      if (parsed.updatedAt && (Date.now() - Number(parsed.updatedAt)) > PAGE_CACHE_TTL_MS) {
        global.localStorage.removeItem('mesati_page_' + ns + '_' + uid);
        return null;
      }
      return parsed.data !== undefined ? parsed.data : parsed;
    } catch (_) {
      return null;
    }
  }

  function setPageCache(namespace, userId, data) {
    const ns = String(namespace || '').trim();
    const uid = String(userId || '').trim();
    if (!ns || !uid || !global.localStorage) return;
    try {
      global.localStorage.setItem('mesati_page_' + ns + '_' + uid, JSON.stringify({
        data: data,
        updatedAt: Date.now()
      }));
    } catch (_) {}
  }

  function clearPageCache(namespace, userId) {
    const ns = String(namespace || '').trim();
    const uid = String(userId || '').trim();
    if (!ns || !uid || !global.localStorage) return;
    try {
      global.localStorage.removeItem('mesati_page_' + ns + '_' + uid);
    } catch (_) {}
  }

  global.fetchWithRetry = fetchWithRetry;
  global.MesatiSession = {
    init: init,
    fetchWithRetry: fetchWithRetry,
    apiGet: apiGet,
    apiPost: apiPost,
    getApiUrl: getApiUrl,
    getLiffId: getLiffId,
    getSessionCache: getSessionCache,
    saveSessionCache: saveSessionCache,
    clearSessionCache: clearSessionCache,
    refreshSessionCache: refreshSessionCache,
    getPageCache: getPageCache,
    setPageCache: setPageCache,
    clearPageCache: clearPageCache
  };
})(window);
