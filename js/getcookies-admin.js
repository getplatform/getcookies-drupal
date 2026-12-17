(function (Drupal, once) {
  'use strict';

  var uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  Drupal.behaviors.getcookiesAdminConnect = {
    attach: function (context, settings) {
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

          var input = document.querySelector('input[name="domain_id"]');
          var enabledCheckbox = document.querySelector('input[name="enabled"]');
          if (input) input.value = domainId;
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
})(Drupal, once);
