// ==UserScript==
// @name         ZeroPoint Copy Pasta
// @namespace    https://github.com/watson0x90/zp-copy-pasta
// @version      1.1.0
// @description  Restores copy and paste between your computer and the Skillable lab VM embedded in the Zero-Point Security course player.
// @author       watson0x90
// @license      MIT
// @homepageURL  https://github.com/watson0x90/zp-copy-pasta
// @updateURL    https://raw.githubusercontent.com/watson0x90/zp-copy-pasta/main/zp-copy-pasta.user.js
// @downloadURL  https://raw.githubusercontent.com/watson0x90/zp-copy-pasta/main/zp-copy-pasta.user.js
// @match        https://*.zeropointsecurity.co.uk/*
// @match        https://*.labondemand.com/*
// @run-at       document-start
// @grant        none
// ==/UserScript==

// Why this exists: the course page loads the lab inside an iframe whose "allow"
// attribute lists autoplay, camera, microphone and fullscreen but not the
// clipboard. Chrome therefore reports clipboard-read and clipboard-write as
// "denied" to the lab client, and its clipboard sync never starts. This script
// adds the two clipboard features to that iframe and reloads the lab once so
// the new permission applies. It does nothing else to the lab.
//
// The lab frames report whether the clipboard is usable, and the course page
// shows that as a small badge at the far right of the course player nav bar.
(function () {
  'use strict';

  var FEATURES = ['clipboard-read', 'clipboard-write'];
  var LAB_HOST = /(^|\.)labondemand\.com$/i;
  var PLAYER_FRAME_ID = 'playerFrame';
  var MAX_FIXES_PER_IFRAME = 3;
  var LOG_PREFIX = '[ZP Copy Pasta]';
  var MESSAGE_TYPE = 'lab-clipboard-status';
  var NAV_SELECTOR = '.-default-course-player-nav';
  var BADGE_ID = 'lab-clipboard-badge';

  // What a lab frame can report, from working to most blocked.
  var STATES = {
    'on': {
      severity: 0,
      text: 'Lab clipboard: on',
      color: '#1b7f3b',
      title: 'Copy and paste between this computer and the lab VM is enabled.'
    },
    'prompt': {
      severity: 1,
      text: 'Lab clipboard: click Allow',
      color: '#9a6700',
      title: 'Chrome will ask for clipboard access. Click Allow.'
    },
    'blocked-site': {
      severity: 2,
      text: 'Lab clipboard: blocked in Chrome',
      color: '#a4262c',
      title: 'Clipboard is blocked in Chrome site settings. Set Clipboard to Allow for this site, then reload.'
    },
    'blocked-page': {
      severity: 3,
      text: 'Lab clipboard: blocked, press F5',
      color: '#a4262c',
      title: 'The course page is still blocking the clipboard for the lab. Reload the page once.'
    }
  };

  function knownState(state) {
    return Object.prototype.hasOwnProperty.call(STATES, state);
  }

  // The most blocked of the reported states, or null if there are none.
  function worstState(states) {
    var worst = null;
    states.forEach(function (state) {
      if (!knownState(state)) return;
      if (worst === null || STATES[state].severity > STATES[worst].severity) worst = state;
    });
    return worst;
  }

  function badgeModel(state) {
    if (!knownState(state)) return null;
    var s = STATES[state];
    return { text: s.text, color: s.color, title: s.title };
  }

  var fixCounts = new WeakMap();
  var watchedIframes = new WeakSet();
  var instrumentedDocs = new WeakSet();

  function isLabUrl(url) {
    if (!url) return false;
    try {
      return LAB_HOST.test(new URL(String(url)).hostname);
    } catch (e) {
      return false;
    }
  }

  // Returns the allow attribute with both clipboard features granted.
  function mergeAllow(existing) {
    var original = existing == null ? '' : String(existing);
    var parts = original.split(';')
      .map(function (p) { return p.trim(); })
      .filter(function (p) { return p; });
    var changed = false;

    FEATURES.forEach(function (feature) {
      var index = -1;
      parts.forEach(function (part, i) {
        if (part.split(/\s+/)[0].toLowerCase() === feature) index = i;
      });
      if (index === -1) {
        parts.push(feature + ' *');
        changed = true;
      } else if (/'none'/i.test(parts[index])) {
        parts[index] = feature + ' *';
        changed = true;
      }
    });

    return { value: changed ? parts.join('; ') : original, changed: changed };
  }

  // A frame on the same origin as its page inherits the page's clipboard
  // permission, so it needs no change and no reload.
  function sameOriginAsPage(iframe) {
    try {
      var pageOrigin = iframe.ownerDocument.defaultView.origin;
      return new URL(String(iframe.src)).origin === pageOrigin;
    } catch (e) {
      return false;
    }
  }

  function needsClipboard(iframe) {
    if (iframe.id === PLAYER_FRAME_ID) return true;
    return isLabUrl(iframe.src) && !sameOriginAsPage(iframe);
  }

  // Grants clipboard access to a lab iframe. Returns true if it changed anything.
  function fixIframe(iframe) {
    if (!needsClipboard(iframe)) return false;

    var merged = mergeAllow(iframe.getAttribute('allow'));
    if (!merged.changed) return false;

    var count = fixCounts.get(iframe) || 0;
    if (count >= MAX_FIXES_PER_IFRAME) return false;
    fixCounts.set(iframe, count + 1);

    iframe.setAttribute('allow', merged.value);

    // The permission is read when the frame navigates, so a lab that has
    // already started loading must be loaded again to pick it up.
    var src = iframe.src;
    if (isLabUrl(src)) iframe.src = src;

    return true;
  }

  if (typeof module === 'object' && module.exports) {
    module.exports = {
      isLabUrl: isLabUrl,
      mergeAllow: mergeAllow,
      fixIframe: fixIframe,
      worstState: worstState,
      badgeModel: badgeModel
    };
    return;
  }

  // ---- Browser only below this line ----

  function log(message) {
    console.info(LOG_PREFIX + ' ' + message);
  }

  function childDocument(iframe) {
    try {
      return iframe.contentDocument;
    } catch (e) {
      return null;
    }
  }

  function handleIframe(iframe) {
    if (fixIframe(iframe)) {
      log('granted clipboard access to iframe ' + (iframe.id || iframe.src.split('?')[0]));
    }
    if (watchedIframes.has(iframe)) return;
    watchedIframes.add(iframe);

    // Same-origin frames without a real URL (about:blank, srcdoc) get no copy
    // of this script, so watch their documents from here.
    var attach = function () {
      var doc = childDocument(iframe);
      if (doc) instrument(doc);
    };
    iframe.addEventListener('load', attach);
    attach();
  }

  function scan(root) {
    Array.prototype.forEach.call(root.querySelectorAll('iframe'), handleIframe);
  }

  function instrument(doc) {
    if (instrumentedDocs.has(doc)) return;
    instrumentedDocs.add(doc);

    scan(doc);

    var observer = new MutationObserver(function (records) {
      records.forEach(function (record) {
        if (record.type === 'attributes') {
          if (record.target.tagName === 'IFRAME') handleIframe(record.target);
          return;
        }
        Array.prototype.forEach.call(record.addedNodes, function (node) {
          if (node.nodeType !== 1) return;
          if (node.tagName === 'IFRAME') handleIframe(node);
          else scan(node);
        });
      });
    });
    observer.observe(doc, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['src', 'allow']
    });
  }

  // ---- Status badge, drawn by the top page ----

  var reports = new Map();   // lab frame window -> last state it reported
  var badge = null;

  function findNav() {
    var nav = document.querySelector(NAV_SELECTOR);
    if (nav) return nav;
    var frames = document.querySelectorAll('iframe');
    for (var i = 0; i < frames.length; i++) {
      var doc = childDocument(frames[i]);
      nav = doc && doc.querySelector(NAV_SELECTOR);
      if (nav) return nav;
    }
    return null;
  }

  function setStyle(el, css) {
    if (el.getAttribute('style') !== css) el.setAttribute('style', css);
  }

  function renderBadge() {
    Array.from(reports.keys()).forEach(function (source) {
      if (!source || source.closed) reports.delete(source);
    });

    var states = [];
    reports.forEach(function (state) { states.push(state); });
    var model = badgeModel(worstState(states));

    if (!model) {
      if (badge && badge.parentNode) badge.parentNode.removeChild(badge);
      return;
    }

    if (!badge) {
      badge = document.createElement('div');
      badge.id = BADGE_ID;
    }
    if (badge.textContent !== model.text) badge.textContent = model.text;
    if (badge.title !== model.title) badge.title = model.title;

    var look = 'padding:4px 10px;border-radius:999px;font:600 12px/1.4 Segoe UI,Arial,sans-serif;' +
      'color:#fff;white-space:nowrap;cursor:default;background:' + model.color + ';';
    var nav = findNav();

    if (nav) {
      var view = nav.ownerDocument.defaultView;
      if (view.getComputedStyle(nav).position === 'static') nav.style.position = 'relative';
      if (badge.parentNode !== nav) nav.appendChild(badge);
      setStyle(badge, look + 'position:absolute;right:16px;top:50%;transform:translateY(-50%);z-index:10;');
    } else if (document.body) {
      // No nav bar on this page: fall back to the top right corner.
      if (badge.parentNode !== document.body) document.body.appendChild(badge);
      setStyle(badge, look + 'position:fixed;right:16px;top:12px;z-index:2147483647;');
    }
  }

  function listenForLabReports() {
    window.addEventListener('message', function (event) {
      var data = event.data;
      if (!isLabUrl(event.origin)) return;
      if (!data || data.type !== MESSAGE_TYPE || !knownState(data.state)) return;
      reports.set(event.source, data.state);
      renderBadge();
    });
    // The course player redraws its nav bar and swaps lessons without a page
    // load, so keep the badge in place and drop it when the lab goes away.
    setInterval(renderBadge, 2000);
  }

  // ---- Status report, sent by each lab frame ----

  function toast(message, ok) {
    var show = function () {
      var box = document.createElement('div');
      box.textContent = message;
      box.style.cssText = 'position:fixed;right:12px;top:12px;z-index:2147483647;padding:8px 12px;' +
        'border-radius:6px;font:13px/1.4 Segoe UI,Arial,sans-serif;color:#fff;' +
        'box-shadow:0 2px 8px rgba(0,0,0,.4);pointer-events:none;background:' + (ok ? '#1b7f3b' : '#a4262c');
      (document.body || document.documentElement).appendChild(box);
      setTimeout(function () { box.remove(); }, ok ? 5000 : 15000);
    };
    if (document.body) show();
    else document.addEventListener('DOMContentLoaded', show);
  }

  function announce(state) {
    log('clipboard status: ' + state);
    if (window.top !== window) {
      // Only a status word is sent, so any embedding page may receive it.
      window.top.postMessage({ type: MESSAGE_TYPE, state: state }, '*');
    } else {
      toast(badgeModel(state).text, STATES[state].severity < 2);
    }
  }

  function reportLabStatus() {
    var policy = document.featurePolicy || document.permissionsPolicy;
    var allowedByPage = !policy || FEATURES.every(function (f) { return policy.allowsFeature(f); });
    if (!allowedByPage) {
      announce('blocked-page');
      return;
    }

    var fromPermission = function (permissionState) {
      if (permissionState === 'granted') return 'on';
      if (permissionState === 'prompt') return 'prompt';
      return 'blocked-site';
    };

    navigator.permissions.query({ name: 'clipboard-read' }).then(function (result) {
      announce(fromPermission(result.state));
      result.onchange = function () { announce(fromPermission(result.state)); };
    }).catch(function () {
      announce('on');
    });
  }

  instrument(document);
  if (isLabUrl(location.href)) reportLabStatus();
  else if (window.top === window) listenForLabReports();
})();
