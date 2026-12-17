(function (Drupal, once) {
  'use strict';

  var uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  var hexRe = /^#[0-9a-f]{6}$/i;
  var DEFAULT_POSITIONS = [
    'bottom-left',
    'bottom-right',
    'bottom-center',
    'bottom-bar',
    'top-left',
    'top-right',
    'top-center',
    'top-bar',
    'center',
    'center-modal'
  ];

  function extractUuid(raw) {
    if (!raw) return '';
    var match = String(raw).match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
    return match ? match[0].toLowerCase() : '';
  }

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function scrubUrlToken() {
    try {
      var currentUrl = new URL(window.location.href);
      var tokenParam = currentUrl.searchParams.get('gc_plugin_token');
      if (tokenParam !== null) {
        var cleanedToken = tokenParam.trim();
        var tokenInput = document.querySelector('input[name="plugin_token"]');
        if (tokenInput && cleanedToken && !tokenInput.value.trim()) {
          tokenInput.value = cleanedToken;
        }
        currentUrl.searchParams.delete('gc_plugin_token');
        window.history.replaceState(null, document.title, currentUrl.toString());
      }
    } catch (e) {
      // Ignore URL API errors in restricted browsers.
    }
  }

  Drupal.behaviors.getcookiesAdminConnect = {
    attach: function (context, settings) {
      scrubUrlToken();

      var config = settings.getcookiesConnect || {};
      var buttons = once('getcookies-connect', '.js-getcookies-connect-btn', context);
      var popup = null;

      buttons.forEach(function (btn) {
        btn.addEventListener('click', function (event) {
          event.preventDefault();
          var targetUrl = btn.getAttribute('href') || config.connectUrl;
          if (!targetUrl) return;
          var w = 560;
          var h = 720;
          var left = Math.max(0, Math.round((window.screen.width - w) / 2));
          var top = Math.max(0, Math.round((window.screen.height - h) / 2));
          popup = window.open(
            targetUrl,
            'getcookies_connect',
            'width=' + w + ',height=' + h + ',left=' + left + ',top=' + top + ',resizable=yes,scrollbars=yes'
          );
          if (popup) {
            popup.focus();
          } else {
            window.location.href = targetUrl;
          }
        });
      });

      if (!window.__getcookiesConnectMessageBound) {
        window.__getcookiesConnectMessageBound = true;
        window.addEventListener('message', function (event) {
          if (event.origin !== 'https://getcookies.co') return;
          var data = event.data;
          if (!data || data.type !== 'getcookies:cms-connected') return;
          if (!config.state || data.state !== config.state) return;

          var domainId = String(data.domainId || '').trim().toLowerCase();
          if (!uuidRe.test(domainId)) return;

          var pluginToken = typeof data.pluginToken === 'string' ? data.pluginToken.trim() : '';
          var input = document.querySelector('input[name="domain_id"]');
          var tokenInput = document.querySelector('input[name="plugin_token"]');
          var enabledCheckbox = document.querySelector('input[name="enabled"]');

          if (input) input.value = domainId;
          if (tokenInput && pluginToken) tokenInput.value = pluginToken;
          if (enabledCheckbox) enabledCheckbox.checked = true;
          if (popup && !popup.closed) popup.close();

          var statusBox = document.getElementById('getcookies-connect-live-status');
          if (statusBox) {
            statusBox.textContent = Drupal.t('Connected to GetCookies! Saving Domain ID @id...', { '@id': domainId });
            statusBox.style.display = 'block';
          }

          var form = input && input.closest('form');
          var submit = form && form.querySelector('input[type="submit"], button[type="submit"]');
          if (submit) {
            submit.click();
          } else if (form) {
            form.submit();
          }
        });
      }
    }
  };

  Drupal.behaviors.getcookiesPaidStudio = {
    attach: function (context, settings) {
      var roots = once('getcookies-paid-studio', '#getcookies-paid-studio-root', context);
      if (!roots.length) return;

      var adminCfg = settings.getcookiesAdmin || {};
      var root = roots[0];
      var apiUrl = String(adminCfg.apiUrl || 'https://getcookies.co').replace(/\/+$/, '');
      var siteUrl = String(adminCfg.siteUrl || window.location.origin);
      var connectUrl = String(adminCfg.connectUrl || 'https://getcookies.co/connect-site?platform=drupal');
      var blockLayoutUrl = String(adminCfg.blockLayoutUrl || '');

      var state = {
        loading: false,
        status: null,
        error: '',
        notice: null,
        cookieFilter: '',
        hiddenSet: {},
        declarationLayout: 'accordion'
      };

      function getLiveDomainId() {
        var inp = document.querySelector('input[name="domain_id"]');
        var raw = inp ? inp.value : adminCfg.domainId;
        return extractUuid(raw);
      }

      function getLiveToken() {
        var inp = document.querySelector('input[name="plugin_token"]');
        var raw = inp ? inp.value : adminCfg.pluginToken;
        return String(raw || '').trim();
      }

      function buildHeaders(token, hasJson) {
        var headers = { Accept: 'application/json' };
        if (hasJson) headers['Content-Type'] = 'application/json';
        if (token) headers.Authorization = 'Bearer ' + token;
        return headers;
      }

      function apiFetch(path, options) {
        var opts = options || {};
        var token = getLiveToken();
        return fetch(apiUrl + path, {
          method: opts.method || 'GET',
          headers: buildHeaders(token, Boolean(opts.body)),
          body: opts.body ? JSON.stringify(opts.body) : undefined
        }).then(function (res) {
          return res.json().catch(function () {
            return {};
          }).then(function (json) {
            if (!res.ok) {
              var detail = (json && (json.detail || json.message || json.error)) || ('HTTP ' + res.status);
              throw new Error(detail);
            }
            return json;
          });
        });
      }

      function cookieKey(cookie) {
        if (cookie && cookie.visibility_key) return String(cookie.visibility_key);
        return String((cookie && cookie.name) || '') + '|' + String((cookie && cookie.domain) || '');
      }

      function setNotice(type, text) {
        state.notice = { type: type, text: text };
      }

      function syncHiddenSetFromStatus(statusData) {
        var hidden = {};
        var decl = statusData && statusData.declaration;
        if (decl && Array.isArray(decl.hidden_cookies)) {
          decl.hidden_cookies.forEach(function (k) {
            hidden[String(k)] = true;
          });
        } else if (decl && Array.isArray(decl.cookies)) {
          decl.cookies.forEach(function (c) {
            if (c.visible === false) {
              hidden[cookieKey(c)] = true;
            }
          });
        }
        state.hiddenSet = hidden;
        state.declarationLayout = (decl && decl.layout) ||
          (statusData && statusData.declaration_summary && statusData.declaration_summary.layout) ||
          'accordion';
      }

      function loadStatus() {
        var domainId = getLiveDomainId();
        state.error = '';
        if (!domainId) {
          state.loading = false;
          state.status = null;
          render();
          return;
        }

        state.loading = true;
        render();

        apiFetch('/api/v1/plugin/domains/' + encodeURIComponent(domainId) + '/status')
          .then(function (data) {
            state.loading = false;
            state.status = data;
            syncHiddenSetFromStatus(data);
            render();
          })
          .catch(function (err) {
            state.loading = false;
            state.error = err.message || Drupal.t('Failed to load GetCookies domain status.');
            render();
          });
      }

      function renderColorField(id, label, value, disabled) {
        var safeVal = hexRe.test(String(value || '')) ? value : '#1976d2';
        return (
          '<div class="gc-field">' +
          '<label for="' + escapeHtml(id) + '">' + escapeHtml(label) + '</label>' +
          '<div class="gc-color-pair">' +
          '<input type="color" class="gc-color-picker" id="' + escapeHtml(id) + '" data-color-for="' + escapeHtml(id) + '_hex" value="' + escapeHtml(safeVal) + '"' + (disabled ? ' disabled' : '') + '>' +
          '<input type="text" class="gc-input" id="' + escapeHtml(id) + '_hex" data-hex-for="' + escapeHtml(id) + '" maxlength="7" value="' + escapeHtml(safeVal) + '"' + (disabled ? ' disabled' : '') + '>' +
          '</div>' +
          '</div>'
        );
      }

      function renderCookieRows(cookies, locked) {
        if (!cookies || !cookies.length) {
          return '<div class="gc-cookie-row gc-cookie-row--locked"><div class="gc-cookie-meta"><div class="gc-cookie-name">' +
            escapeHtml(Drupal.t('No cookies detected yet. Run a Cookie Scan on GetCookies.co to populate your live inventory.')) +
            '</div></div></div>';
        }

        var filter = state.cookieFilter.trim().toLowerCase();
        var visibleRows = cookies.filter(function (c) {
          if (!filter) return true;
          var hay = ((c.name || '') + ' ' + (c.domain || '') + ' ' + (c.category_label || c.category || '') + ' ' + (c.provider || '')).toLowerCase();
          return hay.indexOf(filter) !== -1;
        });

        if (!visibleRows.length) {
          return '<div class="gc-cookie-row"><div class="gc-cookie-meta"><div class="gc-cookie-name">' +
            escapeHtml(Drupal.t('No cookies match your filter.')) +
            '</div></div></div>';
        }

        return visibleRows.map(function (c) {
          var key = cookieKey(c);
          var isVisible = !state.hiddenSet[key];
          var cat = c.category_label || c.category || 'necessary';
          var metaParts = [];
          if (c.domain) metaParts.push(c.domain);
          if (c.provider) metaParts.push(c.provider);
          if (c.duration) metaParts.push(c.duration);

          return (
            '<label class="gc-cookie-row' + (locked ? ' gc-cookie-row--locked' : '') + '">' +
            '<input type="checkbox" class="js-gc-cookie-toggle" data-cookie-key="' + escapeHtml(key) + '"' +
            (isVisible ? ' checked' : '') + (locked ? ' disabled' : '') + '>' +
            '<div class="gc-cookie-meta">' +
            '<div class="gc-cookie-name"><span>' + escapeHtml(c.name || '') + '</span><span class="gc-cat-pill">' + escapeHtml(cat) + '</span></div>' +
            (metaParts.length ? '<div class="gc-cookie-sub">' + escapeHtml(metaParts.join(' · ')) + '</div>' : '') +
            '</div>' +
            '</label>'
          );
        }).join('');
      }

      function renderPreviewMode(statusData) {
        var domainId = getLiveDomainId();
        var urls = (statusData && statusData.urls) || {};
        var upgradeUrl = urls.upgrade || adminCfg.upgradeUrl || 'https://getcookies.co/pricing?utm_source=cms_plugin';
        var appearance = (statusData && statusData.appearance) || {
          layout: 'box',
          position: 'bottom-left',
          border_radius: 8,
          primary_color: '#1976d2',
          background_color: '#ffffff',
          text_color: '#111827',
          button_color: '#1976d2',
          button_text_color: '#ffffff'
        };
        var positions = (statusData && Array.isArray(statusData.valid_positions) && statusData.valid_positions.length)
          ? statusData.valid_positions
          : DEFAULT_POSITIONS;
        var summary = (statusData && statusData.declaration_summary) || {};
        var totalDetected = Number(summary.total_detected_cookies || 0);
        var declCookies = (statusData && statusData.declaration && Array.isArray(statusData.declaration.cookies))
          ? statusData.declaration.cookies
          : null;

        var sampleCookies = [
          { name: '_ga', domain: window.location.hostname || 'example.com', category_label: 'Analytics', duration: '2 years', provider: 'Google Analytics', visible: true },
          { name: '_fbp', domain: window.location.hostname || 'example.com', category_label: 'Marketing', duration: '3 months', provider: 'Meta Pixel', visible: true },
          { name: 'SESS...', domain: window.location.hostname || 'example.com', category_label: 'Necessary', duration: 'Session', provider: 'Drupal', visible: true }
        ];

        var cookiesToShow = declCookies || sampleCookies;
        var detectedLabel = domainId
          ? (totalDetected > 0
            ? Drupal.t('@count active cookies detected on @domain', { '@count': totalDetected, '@domain': statusData.domain || domainId })
            : Drupal.t('Automatic active cookie detection & visibility controls'))
          : Drupal.t('Connect your site to scan & publish your live cookie inventory');

        var html = '<div class="gc-studio-shell">';
        html += '<div class="gc-studio-header">';
        html += '<div class="gc-studio-header-title">';
        html += '<h3>' + escapeHtml(Drupal.t('GetCookies Paid Mode Preview')) + '</h3>';
        html += '<span class="gc-badge gc-badge--free">' + escapeHtml(domainId ? Drupal.t('Free Plan') : Drupal.t('Not Connected')) + '</span>';
        if (statusData && statusData.domain) {
          html += '<span class="gc-badge gc-badge--muted">' + escapeHtml(statusData.domain) + '</span>';
        }
        html += '</div>';
        html += '<div class="gc-studio-header-actions">';
        if (domainId) {
          html += '<button type="button" class="gc-btn gc-btn--secondary js-gc-refresh">' + escapeHtml(Drupal.t('Refresh Status')) + '</button>';
        } else {
          html += '<a href="' + escapeHtml(connectUrl) + '" class="gc-btn gc-btn--secondary js-getcookies-connect-btn">' + escapeHtml(Drupal.t('Connect in 1 Click')) + '</a>';
        }
        html += '<a href="' + escapeHtml(upgradeUrl) + '" target="_blank" rel="noopener noreferrer" class="gc-btn gc-btn--upgrade">' + escapeHtml(Drupal.t('Activate Paid Mode on GetCookies.co →')) + '</a>';
        html += '</div></div>';

        if (state.error) {
          html += '<div class="gc-notice gc-notice--error">' + escapeHtml(state.error) + '</div>';
        }

        html += '<div class="gc-hero-value">';
        html += '<div class="gc-hero-value-text">';
        html += '<strong>' + escapeHtml(Drupal.t('Always-Updated Legal Cookie List on Your Cookie Page')) + '</strong>';
        html += '<p>' + escapeHtml(Drupal.t('Automatically publish an always-updated list of active cookies on your Drupal Cookie Page so you stay legally compliant (GDPR / ePrivacy) without manual edits — plus 1-Click Design Match and full banner styling.')) + '</p>';
        html += '</div>';
        html += '<a href="' + escapeHtml(upgradeUrl) + '" target="_blank" rel="noopener noreferrer" class="gc-btn gc-btn--upgrade">' + escapeHtml(Drupal.t('Activate Paid Mode on GetCookies.co →')) + '</a>';
        html += '</div>';

        html += '<div class="gc-studio-grid">';

        // Locked Card 1: 1-Click Match + Custom Banner Styling
        html += '<div class="gc-card gc-card--locked">';
        html += '<div class="gc-card-head"><div><h4>' + escapeHtml(Drupal.t('1-Click Match Site Design & Custom Banner Styling')) + '</h4>';
        html += '<p>' + escapeHtml(Drupal.t('Auto-extract your Drupal theme colors, font, and corner radius in 1 click, then fine-tune layout and colors.')) + '</p></div>';
        html += '<span class="gc-badge gc-badge--free">' + escapeHtml(Drupal.t('Paid Mode')) + '</span></div>';
        html += '<div><button type="button" class="gc-btn gc-btn--primary" disabled>' + escapeHtml(Drupal.t("Match My Site's Design (Locked)")) + '</button></div>';
        html += '<div class="gc-form-grid">';
        html += '<div class="gc-field"><label>' + escapeHtml(Drupal.t('Layout')) + '</label><select class="gc-select" disabled><option>' + escapeHtml(appearance.layout || 'box') + '</option></select></div>';
        html += '<div class="gc-field"><label>' + escapeHtml(Drupal.t('Position')) + '</label><select class="gc-select" disabled>';
        positions.forEach(function (pos) {
          html += '<option' + (pos === appearance.position ? ' selected' : '') + '>' + escapeHtml(pos) + '</option>';
        });
        html += '</select></div>';
        html += '<div class="gc-field"><label>' + escapeHtml(Drupal.t('Border Radius (px)')) + '</label><input type="number" class="gc-input" value="' + escapeHtml(appearance.border_radius ?? 8) + '" disabled></div>';
        html += renderColorField('gc_prev_primary', Drupal.t('Primary Color'), appearance.primary_color, true);
        html += renderColorField('gc_prev_bg', Drupal.t('Background Color'), appearance.background_color, true);
        html += renderColorField('gc_prev_btn', Drupal.t('Button Color'), appearance.button_color, true);
        html += '</div></div>';

        // Locked Card 2: Dynamic Cookie Page + Per-Cookie Visibility
        html += '<div class="gc-card gc-card--locked">';
        html += '<div class="gc-card-head"><div><h4>' + escapeHtml(Drupal.t('Dynamic Cookie Page & Per-Cookie Visibility')) + '</h4>';
        html += '<p>' + escapeHtml(detectedLabel) + '</p></div>';
        html += '<span class="gc-badge gc-badge--free">' + escapeHtml(Drupal.t('Paid Mode')) + '</span></div>';
        html += '<div class="gc-field"><label>' + escapeHtml(Drupal.t('Cookie Page Layout')) + '</label><select class="gc-select" disabled><option>' + escapeHtml(summary.layout || 'accordion') + '</option></select></div>';
        html += '<div class="gc-cookie-toolbar"><span class="gc-cookie-counter">' +
          escapeHtml(declCookies
            ? Drupal.t('Detected @total cookies on your site', { '@total': totalDetected || declCookies.length })
            : Drupal.t('Preview: Detected active cookies')) +
          '</span></div>';
        html += '<div class="gc-cookie-list">' + renderCookieRows(cookiesToShow, true) + '</div>';
        if (domainId && statusData && !statusData.authenticated && totalDetected > 0) {
          html += '<p style="margin:0;font-size:12px;color:#475569;">' + escapeHtml(Drupal.t('Tip: Reconnect in 1 click or enter your Plugin API Token above to inspect your full detected cookie inventory.')) + '</p>';
        }
        html += '</div>';

        html += '</div>';

        html += '<div class="gc-preview-footer">';
        html += '<div><strong>' + escapeHtml(Drupal.t('Ready to unlock Paid Mode?')) + '</strong> <span style="color:#475569;font-size:13px;">' + escapeHtml(Drupal.t('Starter plans and above include Dynamic Cookie Declaration, Per-Cookie Visibility, 1-Click Design Match, and Branding Removal.')) + '</span></div>';
        html += '<a href="' + escapeHtml(upgradeUrl) + '" target="_blank" rel="noopener noreferrer" class="gc-btn gc-btn--upgrade">' + escapeHtml(Drupal.t('Activate Paid Mode on GetCookies.co →')) + '</a>';
        html += '</div>';

        html += '</div>';
        root.innerHTML = html;
        bindEvents();
      }

      function renderPaidMode(statusData) {
        var domainId = getLiveDomainId();
        var authenticated = Boolean(statusData.authenticated);
        var appearance = statusData.appearance || {};
        var urls = statusData.urls || {};
        var positions = (Array.isArray(statusData.valid_positions) && statusData.valid_positions.length)
          ? statusData.valid_positions
          : DEFAULT_POSITIONS;
        var decl = statusData.declaration || {};
        var cookies = Array.isArray(decl.cookies) ? decl.cookies : [];
        var totalCount = cookies.length ? cookies.length : Number((statusData.declaration_summary && statusData.declaration_summary.total_detected_cookies) || 0);
        var hiddenCount = cookies.reduce(function (acc, c) {
          return acc + (state.hiddenSet[cookieKey(c)] ? 1 : 0);
        }, 0);
        var visibleCount = Math.max(0, totalCount - hiddenCount);

        var embedSnippet = '<div id="getcookies-declaration" data-getcookies-declaration="true" data-domain-id="' + domainId + '"></div>\n<script src="https://getcookies.co/api/v1/widget/cookie-declaration.js" async></script>';

        var html = '<div class="gc-studio-shell">';

        // Header
        html += '<div class="gc-studio-header">';
        html += '<div class="gc-studio-header-title">';
        html += '<h3>' + escapeHtml(Drupal.t('GetCookies Paid Mode Studio')) + '</h3>';
        html += '<span class="gc-badge gc-badge--paid">● ' + escapeHtml(Drupal.t('Paid Mode Active')) + '</span>';
        if (statusData.plan_tier) {
          html += '<span class="gc-badge gc-badge--tier">' + escapeHtml(statusData.plan_tier) + '</span>';
        }
        if (statusData.domain) {
          html += '<span class="gc-badge gc-badge--muted">' + escapeHtml(statusData.domain) + '</span>';
        }
        html += '</div>';
        html += '<div class="gc-studio-header-actions">';
        html += '<button type="button" class="gc-btn gc-btn--secondary js-gc-refresh">' + escapeHtml(Drupal.t('Refresh')) + '</button>';
        if (urls.dashboard) {
          html += '<a href="' + escapeHtml(urls.dashboard) + '" target="_blank" rel="noopener noreferrer" class="gc-btn gc-btn--secondary">' + escapeHtml(Drupal.t('Dashboard ↗')) + '</a>';
        }
        html += '</div></div>';

        if (state.notice) {
          html += '<div class="gc-notice gc-notice--' + escapeHtml(state.notice.type) + '">' + escapeHtml(state.notice.text) + '</div>';
        }
        if (state.error) {
          html += '<div class="gc-notice gc-notice--error">' + escapeHtml(state.error) + '</div>';
        }
        if (!authenticated) {
          html += '<div class="gc-notice gc-notice--warn">' +
            escapeHtml(Drupal.t('Plugin API Token required to edit settings from Drupal. Click "Connect to GetCookies (1 click)" or paste your gcpat_... token above and save.')) +
            ' <a href="' + escapeHtml(connectUrl) + '" class="js-getcookies-connect-btn" style="font-weight:600;margin-left:6px;">' + escapeHtml(Drupal.t('Reconnect in 1 Click')) + '</a>' +
            '</div>';
        }

        // #1 Selling Point Callout
        html += '<div class="gc-hero-value">';
        html += '<div class="gc-hero-value-text">';
        html += '<strong>' + escapeHtml(Drupal.t('Always-Updated Legal Cookie List on Your Cookie Page')) + '</strong>';
        html += '<p>' + escapeHtml(Drupal.t('Place the "Cookie Declaration (GetCookies)" block on your Privacy / Cookie Policy page once — GetCookies automatically keeps every active cookie description, provider, and expiry up to date for GDPR & ePrivacy compliance.')) + '</p>';
        html += '</div>';
        if (blockLayoutUrl) {
          html += '<a href="' + escapeHtml(blockLayoutUrl) + '" class="gc-btn gc-btn--primary">' + escapeHtml(Drupal.t('Place Drupal Block →')) + '</a>';
        }
        html += '</div>';

        html += '<div class="gc-studio-grid">';

        // Card 1: 1-Click Design Match + Banner Customizer
        html += '<div class="gc-card">';
        html += '<div class="gc-card-head"><div><h4>' + escapeHtml(Drupal.t('1-Click Design Match & Banner Customizer')) + '</h4>';
        html += '<p>' + escapeHtml(Drupal.t("Match your Drupal site's live theme automatically or customize layout, position, and colors below.")) + '</p></div></div>';

        html += '<div class="gc-card-actions" style="justify-content:flex-start;">';
        html += '<button type="button" class="gc-btn gc-btn--accent js-gc-match-style"' + (!authenticated ? ' disabled' : '') + '>' + escapeHtml(Drupal.t("✨ 1-Click Match My Site's Design")) + '</button>';
        html += '</div>';

        html += '<div class="gc-form-grid">';
        html += '<div class="gc-field"><label for="gc_layout">' + escapeHtml(Drupal.t('Layout')) + '</label><select id="gc_layout" class="gc-select"' + (!authenticated ? ' disabled' : '') + '>';
        [
          { val: 'box', label: Drupal.t('Floating Box') },
          { val: 'banner', label: Drupal.t('Wide Banner') },
          { val: 'bar', label: Drupal.t('Compact Bar') }
        ].forEach(function (opt) {
          html += '<option value="' + escapeHtml(opt.val) + '"' + (appearance.layout === opt.val ? ' selected' : '') + '>' + escapeHtml(opt.label) + '</option>';
        });
        html += '</select></div>';

        html += '<div class="gc-field"><label for="gc_position">' + escapeHtml(Drupal.t('Position')) + '</label><select id="gc_position" class="gc-select"' + (!authenticated ? ' disabled' : '') + '>';
        positions.forEach(function (pos) {
          html += '<option value="' + escapeHtml(pos) + '"' + (appearance.position === pos ? ' selected' : '') + '>' + escapeHtml(pos) + '</option>';
        });
        html += '</select></div>';

        html += '<div class="gc-field"><label for="gc_border_radius">' + escapeHtml(Drupal.t('Border Radius (px)')) + '</label>';
        html += '<input type="number" id="gc_border_radius" class="gc-input" min="0" max="50" value="' + escapeHtml(appearance.border_radius ?? 8) + '"' + (!authenticated ? ' disabled' : '') + '></div>';

        html += renderColorField('gc_primary_color', Drupal.t('Primary Color'), appearance.primary_color, !authenticated);
        html += renderColorField('gc_background_color', Drupal.t('Background Color'), appearance.background_color, !authenticated);
        html += renderColorField('gc_text_color', Drupal.t('Text Color'), appearance.text_color, !authenticated);
        html += renderColorField('gc_button_color', Drupal.t('Button Color'), appearance.button_color, !authenticated);
        html += renderColorField('gc_button_text_color', Drupal.t('Button Text Color'), appearance.button_text_color, !authenticated);
        html += '</div>';

        html += '<div class="gc-card-actions">';
        html += '<button type="button" class="gc-btn gc-btn--primary js-gc-save-appearance"' + (!authenticated ? ' disabled' : '') + '>' + escapeHtml(Drupal.t('Save Banner Style')) + '</button>';
        if (urls.widget_editor) {
          html += '<a href="' + escapeHtml(urls.widget_editor) + '" target="_blank" rel="noopener noreferrer" class="gc-btn gc-btn--ghost">' + escapeHtml(Drupal.t('Full Visual Editor ↗')) + '</a>';
        }
        html += '</div>';
        html += '</div>';

        // Card 2: Dynamic Cookie Declaration Block & Active Cookie Visibility Picker
        html += '<div class="gc-card">';
        html += '<div class="gc-card-head"><div><h4>' + escapeHtml(Drupal.t('Cookie Page Declaration & Active Cookie Visibility')) + '</h4>';
        html += '<p>' + escapeHtml(Drupal.t('Add the "Cookie Declaration (GetCookies)" block in Structure → Block layout, or paste the embed snippet into a custom page.')) + '</p></div></div>';

        html += '<div class="gc-snippet-box">';
        html += '<div class="gc-snippet-row">';
        html += '<code class="gc-code-pill">' + escapeHtml(embedSnippet) + '</code>';
        html += '<button type="button" class="gc-btn gc-btn--secondary js-gc-copy-embed" data-copy="' + escapeHtml(embedSnippet) + '">' + escapeHtml(Drupal.t('Copy Embed')) + '</button>';
        html += '</div>';
        html += '</div>';

        html += '<div class="gc-form-grid">';
        html += '<div class="gc-field"><label for="gc_decl_layout">' + escapeHtml(Drupal.t('Declaration Layout')) + '</label><select id="gc_decl_layout" class="gc-select"' + (!authenticated ? ' disabled' : '') + '>';
        [
          { val: 'accordion', label: Drupal.t('Collapsible Categories (Accordion)') },
          { val: 'table', label: Drupal.t('Open Category Tables') },
          { val: 'cards', label: Drupal.t('Cookie Cards') },
          { val: 'flat', label: Drupal.t('Single Flat Table') }
        ].forEach(function (opt) {
          html += '<option value="' + escapeHtml(opt.val) + '"' + (state.declarationLayout === opt.val ? ' selected' : '') + '>' + escapeHtml(opt.label) + '</option>';
        });
        html += '</select></div>';
        html += '<div class="gc-field"><label for="gc_cookie_search">' + escapeHtml(Drupal.t('Filter Detected Cookies')) + '</label>';
        html += '<input type="search" id="gc_cookie_search" class="gc-input" placeholder="' + escapeHtml(Drupal.t('Search cookie name or provider...')) + '" value="' + escapeHtml(state.cookieFilter) + '"' + (!authenticated ? ' disabled' : '') + '></div>';
        html += '</div>';

        html += '<div class="gc-cookie-toolbar">';
        html += '<span id="gc-cookie-counter" class="gc-cookie-counter">' +
          escapeHtml(Drupal.t('Showing @visible of @total detected cookies', { '@visible': visibleCount, '@total': totalCount })) +
          '</span>';
        if (authenticated && cookies.length) {
          html += '<div style="display:flex;gap:6px;">';
          html += '<button type="button" class="gc-btn gc-btn--secondary js-gc-show-all" style="min-height:40px;padding:6px 10px;">' + escapeHtml(Drupal.t('Show All')) + '</button>';
          html += '<button type="button" class="gc-btn gc-btn--secondary js-gc-hide-all" style="min-height:40px;padding:6px 10px;">' + escapeHtml(Drupal.t('Hide All')) + '</button>';
          html += '</div>';
        }
        html += '</div>';

        html += '<div class="gc-cookie-list">' + renderCookieRows(cookies, !authenticated) + '</div>';

        html += '<div class="gc-card-actions">';
        html += '<button type="button" class="gc-btn gc-btn--primary js-gc-save-declaration"' + (!authenticated ? ' disabled' : '') + '>' + escapeHtml(Drupal.t('Save Cookie Page & Visibility')) + '</button>';
        if (urls.declaration_editor) {
          html += '<a href="' + escapeHtml(urls.declaration_editor) + '" target="_blank" rel="noopener noreferrer" class="gc-btn gc-btn--ghost">' + escapeHtml(Drupal.t('Declaration Editor ↗')) + '</a>';
        }
        html += '</div>';
        html += '</div>';

        html += '</div></div>';
        root.innerHTML = html;
        bindEvents();
      }

      function render() {
        if (state.loading && !state.status) {
          root.innerHTML = '<div class="gc-studio-loading">' + escapeHtml(Drupal.t('Loading GetCookies Paid Mode Studio...')) + '</div>';
          return;
        }
        if (state.status && state.status.paid_mode === true) {
          renderPaidMode(state.status);
        } else {
          renderPreviewMode(state.status);
        }
      }

      function updateCounter() {
        var counterEl = document.getElementById('gc-cookie-counter');
        if (!counterEl || !state.status || !state.status.declaration) return;
        var cookies = state.status.declaration.cookies || [];
        var totalCount = cookies.length;
        var hiddenCount = cookies.reduce(function (acc, c) {
          return acc + (state.hiddenSet[cookieKey(c)] ? 1 : 0);
        }, 0);
        var visibleCount = Math.max(0, totalCount - hiddenCount);
        counterEl.textContent = Drupal.t('Showing @visible of @total detected cookies', {
          '@visible': visibleCount,
          '@total': totalCount
        });
      }

      function bindEvents() {
        var refreshBtn = root.querySelector('.js-gc-refresh');
        if (refreshBtn) {
          refreshBtn.addEventListener('click', function () {
            state.notice = null;
            loadStatus();
          });
        }

        // Re-bind connect buttons rendered inside dynamic studio markup.
        Drupal.behaviors.getcookiesAdminConnect.attach(root, settings);

        // Sync color pickers <-> hex inputs.
        root.querySelectorAll('[data-color-for]').forEach(function (picker) {
          picker.addEventListener('input', function () {
            var target = document.getElementById(picker.getAttribute('data-color-for'));
            if (target) target.value = picker.value;
          });
        });
        root.querySelectorAll('[data-hex-for]').forEach(function (hexInput) {
          hexInput.addEventListener('input', function () {
            var val = hexInput.value.trim();
            if (hexRe.test(val)) {
              var picker = document.getElementById(hexInput.getAttribute('data-hex-for'));
              if (picker) picker.value = val;
            }
          });
        });

        var matchBtn = root.querySelector('.js-gc-match-style');
        if (matchBtn) {
          matchBtn.addEventListener('click', function () {
            var domainId = getLiveDomainId();
            if (!domainId) return;
            matchBtn.disabled = true;
            var origText = matchBtn.textContent;
            matchBtn.textContent = Drupal.t('Analyzing site design...');
            state.error = '';
            apiFetch('/api/v1/plugin/domains/' + encodeURIComponent(domainId) + '/match-style', {
              method: 'POST',
              body: { url: siteUrl, palette_source: 'page', apply: true }
            }).then(function (resp) {
              if (state.status && resp.appearance) {
                state.status.appearance = resp.appearance;
              }
              setNotice('success', Drupal.t("Matched and applied your site's design from @url!", { '@url': resp.analyzed_url || siteUrl }));
              render();
            }).catch(function (err) {
              matchBtn.disabled = false;
              matchBtn.textContent = origText;
              setNotice('error', err.message || Drupal.t('Failed to match site design.'));
              render();
            });
          });
        }

        var saveAppearanceBtn = root.querySelector('.js-gc-save-appearance');
        if (saveAppearanceBtn) {
          saveAppearanceBtn.addEventListener('click', function () {
            var domainId = getLiveDomainId();
            if (!domainId) return;
            var radiusVal = parseInt((document.getElementById('gc_border_radius') || {}).value, 10);
            if (isNaN(radiusVal)) radiusVal = 8;
            radiusVal = Math.max(0, Math.min(50, radiusVal));

            var payload = {
              layout: (document.getElementById('gc_layout') || {}).value || 'box',
              position: (document.getElementById('gc_position') || {}).value || 'bottom-left',
              border_radius: radiusVal,
              primary_color: ((document.getElementById('gc_primary_color_hex') || {}).value || '').trim(),
              background_color: ((document.getElementById('gc_background_color_hex') || {}).value || '').trim(),
              text_color: ((document.getElementById('gc_text_color_hex') || {}).value || '').trim(),
              button_color: ((document.getElementById('gc_button_color_hex') || {}).value || '').trim(),
              button_text_color: ((document.getElementById('gc_button_text_color_hex') || {}).value || '').trim()
            };

            saveAppearanceBtn.disabled = true;
            saveAppearanceBtn.textContent = Drupal.t('Saving...');
            apiFetch('/api/v1/plugin/domains/' + encodeURIComponent(domainId) + '/appearance', {
              method: 'PATCH',
              body: payload
            }).then(function (resp) {
              if (state.status && resp.appearance) {
                state.status.appearance = resp.appearance;
              }
              setNotice('success', Drupal.t('Banner appearance saved! Your live widget reflects these changes immediately.'));
              render();
            }).catch(function (err) {
              setNotice('error', err.message || Drupal.t('Failed to save banner appearance.'));
              render();
            });
          });
        }

        var copyBtn = root.querySelector('.js-gc-copy-embed');
        if (copyBtn) {
          copyBtn.addEventListener('click', function () {
            var text = copyBtn.getAttribute('data-copy') || '';
            if (navigator.clipboard && navigator.clipboard.writeText) {
              navigator.clipboard.writeText(text).then(function () {
                copyBtn.textContent = Drupal.t('Copied!');
                setTimeout(function () {
                  copyBtn.textContent = Drupal.t('Copy Embed');
                }, 1800);
              });
            }
          });
        }

        var declLayoutSel = document.getElementById('gc_decl_layout');
        if (declLayoutSel) {
          declLayoutSel.addEventListener('change', function () {
            state.declarationLayout = declLayoutSel.value;
          });
        }

        var searchInput = document.getElementById('gc_cookie_search');
        if (searchInput) {
          searchInput.addEventListener('input', function () {
            state.cookieFilter = searchInput.value;
            var listEl = root.querySelector('.gc-cookie-list');
            if (listEl && state.status && state.status.declaration) {
              listEl.innerHTML = renderCookieRows(state.status.declaration.cookies || [], !state.status.authenticated);
              bindCookieToggles();
            }
          });
        }

        var showAllBtn = root.querySelector('.js-gc-show-all');
        if (showAllBtn) {
          showAllBtn.addEventListener('click', function () {
            state.hiddenSet = {};
            render();
          });
        }

        var hideAllBtn = root.querySelector('.js-gc-hide-all');
        if (hideAllBtn) {
          hideAllBtn.addEventListener('click', function () {
            if (state.status && state.status.declaration && Array.isArray(state.status.declaration.cookies)) {
              var next = {};
              state.status.declaration.cookies.forEach(function (c) {
                next[cookieKey(c)] = true;
              });
              state.hiddenSet = next;
              render();
            }
          });
        }

        function bindCookieToggles() {
          root.querySelectorAll('.js-gc-cookie-toggle').forEach(function (cb) {
            cb.addEventListener('change', function () {
              var key = cb.getAttribute('data-cookie-key');
              if (!key) return;
              if (cb.checked) {
                delete state.hiddenSet[key];
              } else {
                state.hiddenSet[key] = true;
              }
              updateCounter();
            });
          });
        }
        bindCookieToggles();

        var saveDeclBtn = root.querySelector('.js-gc-save-declaration');
        if (saveDeclBtn) {
          saveDeclBtn.addEventListener('click', function () {
            var domainId = getLiveDomainId();
            if (!domainId) return;
            var hiddenCookies = Object.keys(state.hiddenSet);
            var layout = (document.getElementById('gc_decl_layout') || {}).value || state.declarationLayout || 'accordion';

            saveDeclBtn.disabled = true;
            saveDeclBtn.textContent = Drupal.t('Saving...');
            apiFetch('/api/v1/plugin/domains/' + encodeURIComponent(domainId) + '/declaration', {
              method: 'PUT',
              body: {
                enabled: true,
                layout: layout,
                hidden_cookies: hiddenCookies
              }
            }).then(function (resp) {
              if (state.status) {
                state.status.declaration = state.status.declaration || {};
                state.status.declaration.layout = layout;
                state.status.declaration.hidden_cookies = hiddenCookies;
                state.status.declaration.total_detected_cookies = resp.total_detected_cookies;
                state.status.declaration.visible_cookies_count = resp.visible_cookies_count;
                state.status.declaration.hidden_cookies_count = resp.hidden_cookies_count;
                if (Array.isArray(resp.cookies)) {
                  state.status.declaration.cookies = resp.cookies;
                }
                syncHiddenSetFromStatus(state.status);
              }
              setNotice('success', Drupal.t('Cookie Page layout and visibility saved (@vis of @tot cookies visible)!', {
                '@vis': resp.visible_cookies_count,
                '@tot': resp.total_detected_cookies
              }));
              render();
            }).catch(function (err) {
              setNotice('error', err.message || Drupal.t('Failed to save cookie declaration settings.'));
              render();
            });
          });
        }
      }

      // Refresh status automatically if domain_id or plugin_token changes.
      var debounceTimer = null;
      ['input[name="domain_id"]', 'input[name="plugin_token"]'].forEach(function (sel) {
        var el = document.querySelector(sel);
        if (el) {
          el.addEventListener('change', function () {
            clearTimeout(debounceTimer);
            debounceTimer = setTimeout(loadStatus, 250);
          });
        }
      });

      loadStatus();
    }
  };
})(Drupal, once);
