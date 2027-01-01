/* ============================================================================
 * MESATI — Shared UI Primitives (window.MesatiUI)
 * Pure vanilla JS, zero dependencies, safe to load in any HTML page
 * ============================================================================ */
(function (global) {
  'use strict';

  // --- HTML Escaping (XSS protection for text & attributes) ---
  const ESCAPE_MAP = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  };

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str).replace(/[&<>"']/g, function (ch) {
      return ESCAPE_MAP[ch];
    });
  }

  // --- Date & Currency Formatting ---
  function getLocalIsoDate(date) {
    const d = date instanceof Date ? date : (date ? new Date(date) : new Date());
    if (Number.isNaN(d.getTime())) return '';
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  const THAI_MONTHS_SHORT = [
    'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.',
    'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'
  ];
  const THAI_MONTHS_LONG = [
    'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
    'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'
  ];

  function parseDateSafe(isoOrDate) {
    if (!isoOrDate) return null;
    if (isoOrDate instanceof Date) {
      return Number.isNaN(isoOrDate.getTime()) ? null : isoOrDate;
    }
    const str = String(isoOrDate).trim();
    // Parse YYYY-MM-DD as local date to avoid UTC midnight shift
    const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str);
    if (isoMatch) {
      return new Date(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]));
    }
    const parsed = new Date(str);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  function formatThaiDate(isoOrDate, options) {
    const opts = options || {};
    const d = parseDateSafe(isoOrDate);
    if (!d) return isoOrDate ? String(isoOrDate) : '-';
    const day = d.getDate();
    const monthArr = opts.longMonth ? THAI_MONTHS_LONG : THAI_MONTHS_SHORT;
    const month = monthArr[d.getMonth()];
    const yearBE = d.getFullYear() + 543;
    const yearStr = opts.shortYear ? String(yearBE).slice(-2) : String(yearBE);
    return day + ' ' + month + ' ' + yearStr;
  }

  function formatCurrency(num, options) {
    const opts = options || {};
    const val = Number(num);
    const safeVal = Number.isFinite(val) ? val : 0;
    const decimals = typeof opts.decimals === 'number' ? opts.decimals : 2;
    const formatted = safeVal.toLocaleString('th-TH', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals
    });
    if (opts.symbol === false) return formatted;
    if (opts.suffix) return formatted + ' บาท';
    return '฿' + formatted;
  }

  // --- Lucide-style Inline SVG Icons ---
  const ICONS = {
    'arrow-left': '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
    'qr-code': '<rect width="5" height="5" x="3" y="3" rx="1"/><rect width="5" height="5" x="16" y="3" rx="1"/><rect width="5" height="5" x="3" y="16" rx="1"/><path d="M21 16h-3a2 2 0 0 0-2 2v3"/><path d="M21 21v.01"/><path d="M12 7v3a2 2 0 0 1-2 2H7"/><path d="M3 12h.01"/><path d="M12 3h.01"/><path d="M12 16v.01"/><path d="M16 12h1"/><path d="M21 12v.01"/><path d="M12 21v-1"/>',
    'camera': '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/>',
    'map-pin': '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
    'clock': '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
    'calendar': '<path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/>',
    'home': '<path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/>',
    'file-text': '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/>',
    'receipt': '<path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z"/><path d="M16 8h-6a2 2 0 1 0 0 4h4a2 2 0 1 1 0 4H8"/><path d="M12 17.5v-11"/>',
    'users': '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    'settings': '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
    'check': '<path d="M20 6 9 17l-5-5"/>',
    'check-circle': '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><path d="m9 11 3 3L22 4"/>',
    'x': '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    'x-circle': '<circle cx="12" cy="12" r="10"/><path d="m15 9-6 6"/><path d="m9 9 6 6"/>',
    'alert-triangle': '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
    'info': '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
    'refresh': '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
    'search': '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
    'download': '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/>',
    'upload': '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" x2="12" y1="3" y2="15"/>',
    'send': '<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>',
    'printer': '<path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><path d="M6 9V3a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v6"/><rect x="6" y="14" width="12" height="8" rx="1"/>',
    'eye': '<path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
    'eye-off': '<path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><line x1="2" x2="22" y1="2" y2="22"/>',
    'lock': '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    'plus': '<path d="M5 12h14"/><path d="M12 5v14"/>',
    'trash': '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/>',
    'edit': '<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/><path d="m15 5 4 4"/>',
    'bell': '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
    'log-in': '<path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><polyline points="10 17 15 12 10 7"/><line x1="15" x2="3" y1="12" y2="12"/>',
    'log-out': '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" x2="9" y1="12" y2="12"/>',
    'sun': '<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>',
    'moon': '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
    'maximize': '<path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/>',
    'shield': '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/>',
    'menu': '<line x1="4" x2="20" y1="12" y2="12"/><line x1="4" x2="20" y1="6" y2="6"/><line x1="4" x2="20" y1="18" y2="18"/>',
    'chevron-right': '<path d="m9 18 6-6-6-6"/>'
  };

  function icon(name, className) {
    const cls = className !== undefined ? className : 'w-5 h-5';
    const body = ICONS[name] || ICONS.info;
    return (
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" ' +
      'stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" ' +
      'class="' + escapeHtml(cls) + '" aria-hidden="true">' + body + '</svg>'
    );
  }

  // --- Unified Status Badge ---
  // Order matters: check negative/pending prefixes (ไม่อนุมัติ, รออนุมัติ, ลืมเช็กอิน)
  // before positive substrings (อนุมัติ, เข้างาน).
  const STATUS_RULES = [
    { match: ['rejected', 'ไม่อนุมัติ', 'ปฏิเสธ'], variant: 'danger' },
    { match: ['cancelrequested', 'ขอยกเลิก', 'รออนุมัติยกเลิก'], variant: 'warning' },
    { match: ['pending', 'รออนุมัติ', 'รอตรวจสอบ'], variant: 'warning' },
    { match: ['cancelled', 'canceled', 'ยกเลิก', 'ยกเลิกแล้ว'], variant: 'neutral' },
    { match: ['missing in', 'ลืมเช็กอิน', 'ขาดเช็กอิน'], variant: 'danger' },
    { match: ['missing out', 'ลืมเช็กเอาต์', 'ขาดเช็กเอาต์'], variant: 'warning' },
    { match: ['absent', 'ขาดงาน'], variant: 'danger' },
    { match: ['early out', 'ออกก่อนเวลา'], variant: 'warning' },
    { match: ['late', 'มาสาย', 'สาย'], variant: 'warning' },
    { match: ['approved', 'อนุมัติแล้ว', 'อนุมัติ'], variant: 'success' },
    { match: ['early bird', 'เข้างานเช้า'], variant: 'success' },
    { match: ['on time', 'normal', 'ปกติ', 'ตรงเวลา', 'เข้างาน'], variant: 'success' },
    { match: ['working', 'กำลังทำงาน'], variant: 'info' },
    { match: ['on leave', 'ลางาน', 'ลาป่วย', 'ลากิจ', 'ลาพักร้อน', 'ลา'], variant: 'info' },
    { match: ['wfh', 'work from home'], variant: 'info' },
    { match: ['extra effort'], variant: 'info' }
  ];

  function renderStatusBadge(status, extraClass) {
    const raw = status === null || status === undefined ? '' : String(status).trim();
    const label = raw || '-';
    const lower = label.toLowerCase();
    let variant = 'neutral';

    for (let i = 0; i < STATUS_RULES.length; i++) {
      const rule = STATUS_RULES[i];
      for (let j = 0; j < rule.match.length; j++) {
        const key = rule.match[j];
        if (lower === key || lower.indexOf(key) !== -1) {
          variant = rule.variant;
          break;
        }
      }
      if (variant !== 'neutral') break;
    }

    const cls = 'ms-badge ms-badge-' + variant + (extraClass ? ' ' + escapeHtml(extraClass) : '');
    return '<span class="' + cls + '">' + escapeHtml(label) + '</span>';
  }

  // --- Floating Toast System ---
  let toastContainer = null;

  function ensureToastContainer() {
    if (toastContainer && document.body.contains(toastContainer)) {
      return toastContainer;
    }
    toastContainer = document.createElement('div');
    toastContainer.className = 'ms-toast-container';
    toastContainer.setAttribute('aria-live', 'polite');
    toastContainer.setAttribute('aria-atomic', 'false');
    document.body.appendChild(toastContainer);
    return toastContainer;
  }

  function showToast(message, type, duration) {
    const kind = type || 'info';
    const ms = typeof duration === 'number' ? duration : (kind === 'loading' ? 0 : 4000);
    const container = ensureToastContainer();

    const variantClass =
      kind === 'success' ? 'ms-toast-success' :
      kind === 'error' || kind === 'danger' ? 'ms-toast-error' :
      kind === 'warning' ? 'ms-toast-warning' :
      'ms-toast-info';

    const iconHtml =
      kind === 'loading' ? '<span class="ms-spinner ms-spinner-sm" aria-hidden="true"></span>' :
      kind === 'success' ? icon('check-circle', 'w-5 h-5') :
      kind === 'error' || kind === 'danger' ? icon('x-circle', 'w-5 h-5') :
      kind === 'warning' ? icon('alert-triangle', 'w-5 h-5') :
      icon('info', 'w-5 h-5');

    const el = document.createElement('div');
    el.className = 'ms-toast ' + variantClass;
    el.setAttribute('role', kind === 'error' || kind === 'danger' ? 'alert' : 'status');
    el.innerHTML =
      '<span class="ms-toast-icon">' + iconHtml + '</span>' +
      '<div class="ms-toast-message">' + escapeHtml(message) + '</div>' +
      '<button type="button" class="ms-toast-close" aria-label="ปิดการแจ้งเตือน">' +
      icon('x', 'w-4 h-4') +
      '</button>';

    let timerId = null;
    let closed = false;

    function close() {
      if (closed) return;
      closed = true;
      if (timerId) {
        clearTimeout(timerId);
        timerId = null;
      }
      el.classList.add('is-leaving');
      setTimeout(function () {
        if (el.parentNode) el.parentNode.removeChild(el);
      }, 190);
    }

    const closeBtn = el.querySelector('.ms-toast-close');
    if (closeBtn) closeBtn.addEventListener('click', close);

    // Keep stack tidy (max 4 visible)
    while (container.children.length >= 4) {
      container.removeChild(container.firstChild);
    }
    container.appendChild(el);

    if (ms > 0) {
      timerId = setTimeout(close, ms);
    }

    return { close: close, element: el };
  }

  function dismissAllToasts() {
    if (toastContainer && toastContainer.parentNode) {
      toastContainer.innerHTML = '';
    }
  }

  // --- Motion Preference & Tactile Haptics ---
  function prefersReducedMotion() {
    try {
      return Boolean(
        global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches
      );
    } catch (_) {
      return false;
    }
  }

  const HAPTIC_PATTERNS = {
    light: 10,
    medium: 18,
    success: [12, 40, 18],
    error: [24, 35, 24]
  };

  function haptic(type) {
    if (prefersReducedMotion()) return;
    const kind = type || 'light';
    const pattern = HAPTIC_PATTERNS[kind] !== undefined ? HAPTIC_PATTERNS[kind] : HAPTIC_PATTERNS.light;
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(pattern);
      }
    } catch (_) {
      // Ignore unsupported or blocked vibration calls
    }
  }

  // --- 1:1 Pointer Swipe-Down to Dismiss for Mobile Bottom Sheets ---
  function isInteractiveTarget(el) {
    if (!el || !el.closest) return false;
    return Boolean(el.closest('input, textarea, select, button, a, label, [contenteditable="true"]'));
  }

  function attachSheetSwipe(sheetEl, onClose, options) {
    if (!sheetEl || typeof onClose !== 'function') {
      return function () {};
    }
    const opts = options || {};
    const mobileMaxWidth = typeof opts.mobileMaxWidth === 'number' ? opts.mobileMaxWidth : 640;
    const backdropEl = opts.backdropEl || (sheetEl.closest ? sheetEl.closest('.ms-modal-backdrop') : null);

    let activePointerId = null;
    let startX = 0;
    let startY = 0;
    let lastY = 0;
    let lastTime = 0;
    let velocity = 0;
    let currentDy = 0;
    let dragging = false;
    let startedOnHandle = false;
    let dismissing = false;

    function resetStyles() {
      sheetEl.classList.remove('is-dragging', 'is-snapping');
      sheetEl.style.transform = '';
      sheetEl.style.transition = '';
      if (backdropEl) {
        backdropEl.style.opacity = '';
        backdropEl.style.transition = '';
      }
    }

    function onPointerDown(e) {
      if (dismissing) return;
      if (e.button !== undefined && e.button !== 0) return;
      if (!opts.alwaysEnable && global.innerWidth >= mobileMaxWidth) return;

      const onHandle = Boolean(e.target && e.target.closest && e.target.closest('.ms-sheet-handle'));
      if (!onHandle) {
        if (isInteractiveTarget(e.target)) return;
        if (sheetEl.scrollTop > 0) return;
      }

      activePointerId = e.pointerId;
      startX = e.clientX;
      startY = e.clientY;
      lastY = e.clientY;
      lastTime = Date.now();
      velocity = 0;
      currentDy = 0;
      startedOnHandle = onHandle;
      dragging = onHandle;

      if (onHandle) {
        sheetEl.classList.remove('is-snapping');
        sheetEl.classList.add('is-dragging');
        try { sheetEl.setPointerCapture(activePointerId); } catch (_) {}
      }
    }

    function onPointerMove(e) {
      if (activePointerId === null || e.pointerId !== activePointerId || dismissing) return;

      const dx = e.clientX - startX;
      const dy = e.clientY - startY;

      if (!dragging) {
        if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) {
          activePointerId = null;
          return;
        }
        if (dy > 6 && Math.abs(dy) > Math.abs(dx) && sheetEl.scrollTop <= 0) {
          dragging = true;
          startY = e.clientY;
          lastY = e.clientY;
          lastTime = Date.now();
          sheetEl.classList.remove('is-snapping');
          sheetEl.classList.add('is-dragging');
          try { sheetEl.setPointerCapture(activePointerId); } catch (_) {}
        } else {
          return;
        }
      }

      const now = Date.now();
      const dt = Math.max(now - lastTime, 1);
      velocity = (e.clientY - lastY) / dt;
      lastY = e.clientY;
      lastTime = now;

      const rawDy = e.clientY - startY;
      currentDy = rawDy;

      // 1:1 tracking downward, rubber-band resistance upward
      const translateY = rawDy >= 0
        ? rawDy
        : -Math.pow(-rawDy, 0.65);

      sheetEl.style.transform = 'translate3d(0, ' + translateY.toFixed(1) + 'px, 0)';

      if (backdropEl && rawDy > 0) {
        const fade = Math.max(0.25, 1 - rawDy / 420);
        backdropEl.style.transition = 'none';
        backdropEl.style.opacity = String(fade);
      }
    }

    function finishDrag(e) {
      if (activePointerId === null || (e && e.pointerId !== activePointerId)) return;
      const pointerId = activePointerId;
      activePointerId = null;

      try {
        if (sheetEl.hasPointerCapture && sheetEl.hasPointerCapture(pointerId)) {
          sheetEl.releasePointerCapture(pointerId);
        }
      } catch (_) {}

      if (!dragging) return;
      dragging = false;
      sheetEl.classList.remove('is-dragging');

      const sheetHeight = sheetEl.offsetHeight || 300;
      const threshold = Math.min(120, sheetHeight * 0.28);
      const shouldDismiss = (currentDy > threshold) || (velocity > 0.55 && currentDy > 32);

      if (shouldDismiss) {
        dismissing = true;
        haptic('light');

        if (prefersReducedMotion()) {
          resetStyles();
          dismissing = false;
          onClose();
          return;
        }

        sheetEl.style.transition = 'transform 180ms var(--ease-press, cubic-bezier(0.2, 0, 0, 1))';
        sheetEl.style.transform = 'translate3d(0, 100%, 0)';
        if (backdropEl) {
          backdropEl.style.transition = 'opacity 180ms var(--ease-press, cubic-bezier(0.2, 0, 0, 1))';
          backdropEl.style.opacity = '0';
        }

        setTimeout(function () {
          resetStyles();
          dismissing = false;
          onClose();
        }, 185);
      } else {
        // Spring snap-back to resting position
        sheetEl.classList.add('is-snapping');
        sheetEl.style.transform = 'translate3d(0, 0, 0)';
        if (backdropEl) {
          backdropEl.style.transition = 'opacity var(--dur-fast, 180ms) var(--ease-spring, cubic-bezier(0.22, 1, 0.36, 1))';
          backdropEl.style.opacity = '';
        }
        setTimeout(function () {
          if (!dragging && !dismissing) {
            resetStyles();
          }
        }, 350);
      }
    }

    sheetEl.addEventListener('pointerdown', onPointerDown);
    sheetEl.addEventListener('pointermove', onPointerMove);
    sheetEl.addEventListener('pointerup', finishDrag);
    sheetEl.addEventListener('pointercancel', finishDrag);

    return function detach() {
      sheetEl.removeEventListener('pointerdown', onPointerDown);
      sheetEl.removeEventListener('pointermove', onPointerMove);
      sheetEl.removeEventListener('pointerup', finishDrag);
      sheetEl.removeEventListener('pointercancel', finishDrag);
      resetStyles();
    };
  }

  // --- Accessible Confirm & Prompt Modals ---
  function openConfirmModal(options) {
    const opts = options || {};
    const title = opts.title || 'ยืนยันการทำรายการ';
    const message = opts.message || '';
    const confirmText = opts.confirmText || 'ยืนยัน';
    const cancelText = opts.cancelText || 'ยกเลิก';
    const danger = Boolean(opts.danger);

    return new Promise(function (resolve) {
      const previousFocus = document.activeElement;
      const titleId = 'ms-modal-title-' + Date.now();
      const backdrop = document.createElement('div');
      backdrop.className = 'ms-modal-backdrop';
      backdrop.innerHTML =
        '<div class="ms-modal" role="dialog" aria-modal="true" aria-labelledby="' + titleId + '">' +
          '<div class="ms-sheet-handle" aria-hidden="true"></div>' +
          '<div class="ms-modal-header">' +
            '<h3 id="' + titleId + '" class="ms-modal-title">' + escapeHtml(title) + '</h3>' +
          '</div>' +
          (message ? '<div class="ms-modal-body">' + escapeHtml(message) + '</div>' : '') +
          '<div class="ms-modal-footer">' +
            '<button type="button" class="ms-btn ms-btn-secondary" data-ms-cancel>' + escapeHtml(cancelText) + '</button>' +
            '<button type="button" class="ms-btn ' + (danger ? 'ms-btn-danger' : 'ms-btn-primary') + '" data-ms-confirm>' + escapeHtml(confirmText) + '</button>' +
          '</div>' +
        '</div>';

      const modalEl = backdrop.querySelector('.ms-modal');
      let settled = false;
      let detachSwipe = null;

      function finish(result) {
        if (detachSwipe) {
          detachSwipe();
          detachSwipe = null;
        }
        if (backdrop.parentNode) backdrop.parentNode.removeChild(backdrop);
        if (previousFocus && typeof previousFocus.focus === 'function') {
          try { previousFocus.focus(); } catch (_) {}
        }
        resolve(result);
      }

      function cleanup(result, immediate) {
        if (settled) return;
        settled = true;
        document.removeEventListener('keydown', onKeyDown);

        if (immediate) {
          finish(result);
          return;
        }

        backdrop.classList.add('is-closing');
        const delay = prefersReducedMotion() ? 125 : 185;
        setTimeout(function () {
          finish(result);
        }, delay);
      }

      function onKeyDown(e) {
        if (e.key === 'Escape') {
          e.preventDefault();
          cleanup(false);
        }
      }

      backdrop.addEventListener('click', function (e) {
        if (e.target === backdrop) cleanup(false);
      });
      backdrop.querySelector('[data-ms-cancel]').addEventListener('click', function () {
        cleanup(false);
      });
      backdrop.querySelector('[data-ms-confirm]').addEventListener('click', function () {
        haptic('light');
        cleanup(true);
      });

      detachSwipe = attachSheetSwipe(modalEl, function () {
        cleanup(false, true);
      }, { backdropEl: backdrop });

      document.addEventListener('keydown', onKeyDown);
      document.body.appendChild(backdrop);

      const confirmBtn = backdrop.querySelector('[data-ms-confirm]');
      if (confirmBtn) confirmBtn.focus();
    });
  }

  function openPromptModal(options) {
    const opts = options || {};
    const title = opts.title || 'กรอกข้อมูล';
    const message = opts.message || '';
    const placeholder = opts.placeholder || '';
    const defaultValue = opts.defaultValue || '';
    const required = Boolean(opts.required);
    const confirmText = opts.confirmText || 'ยืนยัน';
    const cancelText = opts.cancelText || 'ยกเลิก';
    const danger = Boolean(opts.danger);
    const multiline = Boolean(opts.multiline);

    return new Promise(function (resolve) {
      const previousFocus = document.activeElement;
      const titleId = 'ms-prompt-title-' + Date.now();
      const inputId = 'ms-prompt-input-' + Date.now();
      const errId = 'ms-prompt-err-' + Date.now();

      const inputMarkup = multiline
        ? '<textarea id="' + inputId + '" class="ms-textarea" rows="3" placeholder="' + escapeHtml(placeholder) + '">' + escapeHtml(defaultValue) + '</textarea>'
        : '<input id="' + inputId + '" type="text" class="ms-input" placeholder="' + escapeHtml(placeholder) + '" value="' + escapeHtml(defaultValue) + '">';

      const backdrop = document.createElement('div');
      backdrop.className = 'ms-modal-backdrop';
      backdrop.innerHTML =
        '<div class="ms-modal" role="dialog" aria-modal="true" aria-labelledby="' + titleId + '">' +
          '<div class="ms-sheet-handle" aria-hidden="true"></div>' +
          '<div class="ms-modal-header">' +
            '<h3 id="' + titleId + '" class="ms-modal-title">' + escapeHtml(title) + '</h3>' +
          '</div>' +
          (message ? '<div class="ms-modal-body" style="margin-bottom:12px;">' + escapeHtml(message) + '</div>' : '') +
          '<div class="ms-field">' +
            inputMarkup +
            '<p id="' + errId + '" class="ms-field-error" style="display:none;" role="alert"></p>' +
          '</div>' +
          '<div class="ms-modal-footer">' +
            '<button type="button" class="ms-btn ms-btn-secondary" data-ms-cancel>' + escapeHtml(cancelText) + '</button>' +
            '<button type="button" class="ms-btn ' + (danger ? 'ms-btn-danger' : 'ms-btn-primary') + '" data-ms-confirm>' + escapeHtml(confirmText) + '</button>' +
          '</div>' +
        '</div>';

      const modalEl = backdrop.querySelector('.ms-modal');
      const inputEl = backdrop.querySelector('#' + inputId);
      const errEl = backdrop.querySelector('#' + errId);

      let settled = false;
      let detachSwipe = null;

      function finish(result) {
        if (detachSwipe) {
          detachSwipe();
          detachSwipe = null;
        }
        if (backdrop.parentNode) backdrop.parentNode.removeChild(backdrop);
        if (previousFocus && typeof previousFocus.focus === 'function') {
          try { previousFocus.focus(); } catch (_) {}
        }
        resolve(result);
      }

      function cleanup(result, immediate) {
        if (settled) return;
        settled = true;
        document.removeEventListener('keydown', onKeyDown);

        if (immediate) {
          finish(result);
          return;
        }

        backdrop.classList.add('is-closing');
        const delay = prefersReducedMotion() ? 125 : 185;
        setTimeout(function () {
          finish(result);
        }, delay);
      }

      function submit() {
        const val = inputEl ? inputEl.value.trim() : '';
        if (required && !val) {
          haptic('error');
          if (inputEl) inputEl.classList.add('is-invalid');
          if (errEl) {
            errEl.textContent = 'กรุณากรอกข้อมูลก่อนยืนยัน';
            errEl.style.display = 'block';
          }
          if (inputEl) inputEl.focus();
          return;
        }
        haptic('light');
        cleanup(val);
      }

      function onKeyDown(e) {
        if (e.key === 'Escape') {
          e.preventDefault();
          cleanup(null);
        } else if (e.key === 'Enter' && !multiline && document.activeElement === inputEl) {
          e.preventDefault();
          submit();
        }
      }

      if (inputEl) {
        inputEl.addEventListener('input', function () {
          inputEl.classList.remove('is-invalid');
          if (errEl) errEl.style.display = 'none';
        });
      }

      backdrop.addEventListener('click', function (e) {
        if (e.target === backdrop) cleanup(null);
      });
      backdrop.querySelector('[data-ms-cancel]').addEventListener('click', function () {
        cleanup(null);
      });
      backdrop.querySelector('[data-ms-confirm]').addEventListener('click', submit);

      detachSwipe = attachSheetSwipe(modalEl, function () {
        cleanup(null, true);
      }, { backdropEl: backdrop });

      document.addEventListener('keydown', onKeyDown);
      document.body.appendChild(backdrop);

      if (inputEl) {
        inputEl.focus();
        if (defaultValue && typeof inputEl.setSelectionRange === 'function') {
          inputEl.setSelectionRange(defaultValue.length, defaultValue.length);
        }
      }
    });
  }

  // --- Safe Button Loading State ---
  const buttonStateMap = new WeakMap();

  function setButtonLoading(btn, loading, loadingText) {
    if (!btn) return;
    if (loading) {
      if (!buttonStateMap.has(btn)) {
        buttonStateMap.set(btn, {
          html: btn.innerHTML,
          disabled: btn.disabled
        });
      }
      btn.disabled = true;
      btn.setAttribute('aria-busy', 'true');
      const label = loadingText !== undefined && loadingText !== null
        ? escapeHtml(loadingText)
        : 'กำลังดำเนินการ...';
      btn.innerHTML = '<span class="ms-spinner ms-spinner-sm" aria-hidden="true"></span><span>' + label + '</span>';
    } else {
      const saved = buttonStateMap.get(btn);
      if (saved) {
        btn.innerHTML = saved.html;
        btn.disabled = saved.disabled;
        buttonStateMap.delete(btn);
      } else {
        btn.disabled = false;
      }
      btn.removeAttribute('aria-busy');
    }
  }

  // --- Unified Employee Bottom Quick-Nav ---
  const BOTTOM_NAV_ITEMS = [
    { key: 'home', href: 'index.html', label: 'หน้าหลัก', icon: 'home' },
    { key: 'leave', href: 'leave.html', label: 'ลางาน', icon: 'calendar' },
    { key: 'wfh', href: 'wfh.html', label: 'WFH', icon: 'map-pin' },
    { key: 'correction', href: 'correction.html', label: 'แก้เวลา', icon: 'clock' },
    { key: 'slip', href: 'slip.html', label: 'สลิป', icon: 'receipt' }
  ];

  const prefetchedPages = {};
  function prefetchPage(href) {
    if (!href || prefetchedPages[href]) return;
    prefetchedPages[href] = true;
    try {
      const link = document.createElement('link');
      link.rel = 'prefetch';
      link.as = 'document';
      link.href = href;
      document.head.appendChild(link);
    } catch (_) {}
  }

  function renderBottomNav(activeKey, target) {
    const active = String(activeKey || '').toLowerCase();
    const links = BOTTOM_NAV_ITEMS.map(function (item) {
      const isCurrent = item.key === active;
      return (
        '<a href="' + item.href + '" class="ms-bottom-nav-item' + (isCurrent ? ' is-active' : '') + '"' +
        (isCurrent ? ' aria-current="page"' : '') + '>' +
          icon(item.icon, 'w-5 h-5') +
          '<span>' + escapeHtml(item.label) + '</span>' +
        '</a>'
      );
    }).join('');

    const html =
      '<nav class="ms-bottom-nav no-print" aria-label="เมนูหลักพนักงาน">' +
        '<div class="ms-bottom-nav-inner">' + links + '</div>' +
      '</nav>';

    if (target) {
      const el = typeof target === 'string' ? document.querySelector(target) : target;
      if (el) {
        el.innerHTML = html;
        el.querySelectorAll('a.ms-bottom-nav-item:not(.is-active)').forEach(function (a) {
          const href = a.getAttribute('href');
          a.addEventListener('pointerdown', function () { prefetchPage(href); }, { passive: true, once: true });
        });
      }
    }

    // Idle prefetch sibling tabs so tab switches feel instant
    const scheduleIdle = global.requestIdleCallback || function (cb) { return setTimeout(cb, 1200); };
    scheduleIdle(function () {
      BOTTOM_NAV_ITEMS.forEach(function (item) {
        if (item.key !== active) prefetchPage(item.href);
      });
    });

    return html;
  }

  function extractAttachmentFromReason(rawReason) {
    const str = String(rawReason || '');
    const m = str.match(/\[เอกสารแนบ:\s*(https?:\/\/[^\]\s]+)\]/i);
    const attachmentUrl = m ? m[1].trim() : '';
    const cleanReason = str.replace(/\s*\[เอกสารแนบ:\s*https?:\/\/[^\]\s]+\]/gi, '').trim();
    return { cleanReason: cleanReason, attachmentUrl: attachmentUrl };
  }

  function renderAttachmentLinkHtml(url, label) {
    if (!url || !/^https?:\/\//i.test(String(url))) return '';
    return (
      '<a href="' + escapeHtml(url) + '" target="_blank" rel="noopener noreferrer" ' +
        'class="inline-flex items-center gap-1.5 mt-1.5 px-2.5 py-1 rounded-lg text-xs font-medium bg-brand-soft text-brand-ink border border-brand-primary/40 hover:bg-brand-primary/20 transition-colors">' +
        icon('file-text', 'w-3.5 h-3.5') +
        '<span>' + escapeHtml(label || 'ดูเอกสารแนบ') + '</span>' +
      '</a>'
    );
  }

  function prepareAttachmentPayload(file, maxSizeMb) {
    const limitMb = Number(maxSizeMb) || 3;
    const maxBytes = limitMb * 1024 * 1024;
    return new Promise(function (resolve, reject) {
      if (!file) { resolve(null); return; }
      const mime = String(file.type || '').toLowerCase();
      const isPdf = mime === 'application/pdf' || /\.pdf$/i.test(file.name || '');
      const isImg = mime.indexOf('image/') === 0 || /\.(jpe?g|png|webp|heic)$/i.test(file.name || '');
      if (!isPdf && !isImg) {
        reject(new Error('รองรับเฉพาะไฟล์รูปภาพ (JPG/PNG/WebP) หรือ PDF เท่านั้น'));
        return;
      }
      if (isPdf) {
        if (file.size > maxBytes) {
          reject(new Error('ไฟล์ PDF ต้องมีขนาดไม่เกิน ' + limitMb + ' MB'));
          return;
        }
        const reader = new FileReader();
        reader.onload = function () {
          const dataUrl = String(reader.result || '');
          const b64 = dataUrl.indexOf(',') !== -1 ? dataUrl.split(',')[1] : dataUrl;
          resolve({
            fileName: file.name || 'attachment.pdf',
            mimeType: 'application/pdf',
            base64: b64,
            sizeBytes: file.size
          });
        };
        reader.onerror = function () { reject(new Error('ไม่สามารถอ่านไฟล์ PDF ได้')); };
        reader.readAsDataURL(file);
        return;
      }

      // Compress image via canvas to max 1280px JPEG for fast mobile upload
      const reader = new FileReader();
      reader.onload = function () {
        const img = new Image();
        img.onload = function () {
          try {
            const maxDim = 1280;
            let w = img.naturalWidth || img.width;
            let h = img.naturalHeight || img.height;
            if (w > maxDim || h > maxDim) {
              if (w >= h) { h = Math.round((h * maxDim) / w); w = maxDim; }
              else { w = Math.round((w * maxDim) / h); h = maxDim; }
            }
            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(0, 0, w, h);
            ctx.drawImage(img, 0, 0, w, h);
            const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
            const b64 = dataUrl.split(',')[1] || '';
            const approxBytes = Math.round((b64.length * 3) / 4);
            if (approxBytes > maxBytes) {
              reject(new Error('รูปภาพมีขนาดใหญ่เกิน ' + limitMb + ' MB กรุณาเลือกรูปที่เล็กลง'));
              return;
            }
            const baseName = String(file.name || 'evidence').replace(/\.[^.]+$/, '');
            resolve({
              fileName: baseName + '.jpg',
              mimeType: 'image/jpeg',
              base64: b64,
              sizeBytes: approxBytes
            });
          } catch (err) {
            reject(new Error('ไม่สามารถบีบอัดรูปภาพได้'));
          }
        };
        img.onerror = function () {
          // Fallback for HEIC or formats not decodable by canvas
          if (file.size > maxBytes) {
            reject(new Error('ไฟล์รูปต้องมีขนาดไม่เกิน ' + limitMb + ' MB'));
            return;
          }
          const dataUrl = String(reader.result || '');
          const b64 = dataUrl.indexOf(',') !== -1 ? dataUrl.split(',')[1] : dataUrl;
          resolve({
            fileName: file.name || 'evidence.jpg',
            mimeType: mime || 'image/jpeg',
            base64: b64,
            sizeBytes: file.size
          });
        };
        img.src = String(reader.result || '');
      };
      reader.onerror = function () { reject(new Error('ไม่สามารถอ่านไฟล์รูปภาพได้')); };
      reader.readAsDataURL(file);
    });
  }

  global.MesatiUI = {
    escapeHtml: escapeHtml,
    getLocalIsoDate: getLocalIsoDate,
    formatThaiDate: formatThaiDate,
    formatCurrency: formatCurrency,
    showToast: showToast,
    dismissAllToasts: dismissAllToasts,
    openConfirmModal: openConfirmModal,
    openPromptModal: openPromptModal,
    renderStatusBadge: renderStatusBadge,
    setButtonLoading: setButtonLoading,
    icon: icon,
    renderBottomNav: renderBottomNav,
    haptic: haptic,
    attachSheetSwipe: attachSheetSwipe,
    prepareAttachmentPayload: prepareAttachmentPayload,
    extractAttachmentFromReason: extractAttachmentFromReason,
    renderAttachmentLinkHtml: renderAttachmentLinkHtml
  };
})(window);
