<?php

declare(strict_types=1);

namespace Drupal\getcookies\Form;

use Drupal\Core\Form\ConfigFormBase;
use Drupal\Core\Form\FormStateInterface;
use Drupal\Core\Url;

/**
 * Configuration form for GetCookies Consent settings.
 */
class GetCookiesSettingsForm extends ConfigFormBase {

  /**
   * {@inheritdoc}
   */
  protected function getEditableConfigNames(): array {
    return ['getcookies.settings'];
  }

  /**
   * {@inheritdoc}
   */
  public function getFormId(): string {
    return 'getcookies_settings_form';
  }

  /**
   * Extract a 36-character UUID from a raw Domain ID, URL, or loader snippet.
   */
  public static function extractDomainId(string $raw): string {
    $trimmed = trim($raw);
    if ($trimmed === '') {
      return '';
    }
    if (preg_match('/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i', $trimmed, $matches)) {
      return strtolower($matches[0]);
    }
    return $trimmed;
  }

  /**
   * Check whether a string is a valid 36-character UUID.
   */
  public static function isValidUuid(string $value): bool {
    return (bool) preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i', $value);
  }

  /**
   * Get or generate a per-session CSRF state token for 1-Click Connect.
   */
  private function getConnectState(): string {
    $session = $this->getRequest()->getSession();
    $state = (string) $session->get('getcookies_connect_state', '');
    if ($state === '') {
      $state = bin2hex(random_bytes(16));
      $session->set('getcookies_connect_state', $state);
    }
    return $state;
  }

  /**
   * {@inheritdoc}
   */
  public function buildForm(array $form, FormStateInterface $form_state): array {
    $request = $this->getRequest();
    $state = $this->getConnectState();

    // Handle 1-Click Connect redirect callback (?gc_connected_domain_id=&gc_state=&gc_plugin_token=).
    $raw_connected_id = (string) $request->query->get('gc_connected_domain_id', '');
    $returned_state = (string) $request->query->get('gc_state', '');
    $raw_plugin_token = trim((string) $request->query->get('gc_plugin_token', ''));
    if ($raw_connected_id !== '' && $returned_state !== '') {
      $extracted_cb = self::extractDomainId($raw_connected_id);
      if (hash_equals($state, $returned_state) && self::isValidUuid($extracted_cb)) {
        $settings_to_save = $this->config('getcookies.settings')
          ->set('enabled', TRUE)
          ->set('domain_id', $extracted_cb);
        if ($raw_plugin_token !== '') {
          $settings_to_save->set('plugin_token', $raw_plugin_token);
        }
        $settings_to_save->save();
        if (\Drupal::hasService('cache_tags.invalidator')) {
          \Drupal::service('cache_tags.invalidator')->invalidateTags([
            'config:getcookies.settings',
            'getcookies:declaration',
          ]);
        }
        $request->getSession()->remove('getcookies_connect_state');
        $state = $this->getConnectState();
        $this->messenger()->addStatus($this->t('Connected to GetCookies! Domain ID @id has been saved.', ['@id' => $extracted_cb]));
      }
      else {
        $this->messenger()->addError($this->t('Could not verify GetCookies connection callback. Please try connecting again.'));
      }
    }

    $config = $this->config('getcookies.settings');
    $enabled = (bool) $config->get('enabled');
    $domain_id = self::extractDomainId((string) $config->get('domain_id'));
    $plugin_token = trim((string) $config->get('plugin_token'));
    $standalone_raw = $config->get('standalone_free_mode');
    $standalone = $standalone_raw === NULL ? TRUE : (bool) $standalone_raw;
    $oembed_raw = $config->get('oembed_blocking');
    $oembed_blocking = $oembed_raw === NULL ? TRUE : (bool) $oembed_raw;
    $is_connected = $enabled && $domain_id !== '' && self::isValidUuid($domain_id);
    $is_standalone_active = $enabled && !$is_connected && $standalone;

    $site_url = Url::fromRoute('<front>', [], ['absolute' => TRUE])->toString();
    $preview_url = Url::fromRoute('<front>', [], ['absolute' => TRUE, 'query' => ['getcookies_preview' => '1']])->toString();
    $callback_url = Url::fromRoute('getcookies.settings', [], ['absolute' => TRUE])->toString();
    $connect_url = Url::fromUri('https://getcookies.co/connect-site', [
      'query' => [
        'platform' => 'drupal',
        'site' => $site_url,
        'callback' => $callback_url,
        'state' => $state,
      ],
    ])->toString();

    if ($is_connected) {
      $widget_url = Url::fromUri('https://getcookies.co/domains/' . rawurlencode($domain_id) . '/widget')->toString();
      $scans_url = Url::fromUri('https://getcookies.co/domains/' . rawurlencode($domain_id) . '/scans')->toString();
      $form['status_banner'] = [
        '#type' => 'container',
        '#attributes' => ['class' => ['messages', 'messages--status']],
        'content' => [
          '#markup' => $this->t(
            '<strong>Connected &amp; Ready (GetCookies Cloud):</strong> Consent banner is active for Domain ID <code>@domain_id</code>.<br><a href=":preview_url" target="_blank" rel="noopener noreferrer" class="button button--primary">Preview Banner</a> <a href=":widget_url" target="_blank" rel="noopener noreferrer" class="button">Customize Banner</a> <a href=":scans_url" target="_blank" rel="noopener noreferrer" class="button">Cookie Scan &amp; Leak Check</a>',
            [
              '@domain_id' => $domain_id,
              ':preview_url' => $preview_url,
              ':widget_url' => $widget_url,
              ':scans_url' => $scans_url,
            ]
          ),
        ],
      ];
    }
    elseif ($is_standalone_active) {
      $form['status_banner'] = [
        '#type' => 'container',
        '#attributes' => ['class' => ['messages', 'messages--status']],
        'content' => [
          '#markup' => $this->t(
            '<strong>Free Standalone Mode Active (No account needed):</strong> Your site shows a GDPR &amp; Google Consent Mode v2 banner locally (with a discreet "Powered by GetCookies" badge). Connect in 1 click for automated cookie scans, consent logs, and ad-free paid plans.<br><a href=":connect_url" class="button button--primary js-getcookies-connect-btn">Connect to GetCookies (1 click)</a> <a href=":preview_url" target="_blank" rel="noopener noreferrer" class="button">Preview Banner</a>',
            [
              ':connect_url' => $connect_url,
              ':preview_url' => $preview_url,
            ]
          ),
        ],
      ];
    }
    else {
      $form['status_banner'] = [
        '#type' => 'container',
        '#attributes' => ['class' => ['messages', 'messages--warning']],
        'content' => [
          '#markup' => $this->t(
            '<strong>Setup Needed:</strong> Enable GetCookies below, or connect in 1 click.<br><a href=":connect_url" class="button button--primary js-getcookies-connect-btn">Connect to GetCookies (1 click)</a> <a href=":preview_url" target="_blank" rel="noopener noreferrer" class="button">Preview Banner</a>',
            [
              ':connect_url' => $connect_url,
              ':preview_url' => $preview_url,
            ]
          ),
        ],
      ];
    }

    $form['connect_live_status'] = [
      '#markup' => '<div id="getcookies-connect-live-status" class="messages messages--status" style="display:none;"></div>',
    ];

    $form['enabled'] = [
      '#type' => 'checkbox',
      '#title' => $this->t('Enable GetCookies Consent banner'),
      '#default_value' => $enabled,
      '#description' => $this->t('Loads the GetCookies widget synchronously in &lt;head&gt; on all non-admin pages.'),
    ];

    $form['standalone_free_mode'] = [
      '#type' => 'checkbox',
      '#title' => $this->t('Enable Free Standalone Mode when Domain ID is empty'),
      '#default_value' => $standalone,
      '#description' => $this->t('Shows a working GDPR &amp; Google Consent Mode v2 banner locally with no account required (displays a discreet "Powered by GetCookies" badge).'),
    ];

    $form['domain_id'] = [
      '#type' => 'textfield',
      '#title' => $this->t('GetCookies Domain ID (optional when Free Standalone Mode is enabled)'),
      '#default_value' => $domain_id,
      '#maxlength' => 512,
      '#placeholder' => '550e8400-e29b-41d4-a716-446655440000',
      '#description' => $this->t(
        'Connect in 1 click above, or paste your 36-character Domain UUID / full loader snippet from your <a href=":dashboard" target="_blank" rel="noopener noreferrer">GetCookies Dashboard</a>.',
        [':dashboard' => 'https://getcookies.co/dashboard']
      ),
    ];

    $form['plugin_token'] = [
      '#type' => 'textfield',
      '#title' => $this->t('GetCookies Plugin API Token (gcpat_...)'),
      '#default_value' => $plugin_token,
      '#maxlength' => 512,
      '#placeholder' => 'gcpat_...',
      '#attributes' => [
        'autocomplete' => 'off',
        'spellcheck' => 'false',
        'data-getcookies-token' => '1',
      ],
      '#description' => $this->t(
        'Automatically filled when you use <strong>Connect to GetCookies (1 click)</strong>. Used by Paid Mode Studio below for 1-Click Design Match, Banner Styling, and Cookie Visibility Controls. You can also generate a token in your <a href=":tokens" target="_blank" rel="noopener noreferrer">GetCookies Account Settings</a>.',
        [':tokens' => 'https://getcookies.co/settings/tokens']
      ),
    ];

    $form['oembed_blocking'] = [
      '#type' => 'checkbox',
      '#title' => $this->t('Hold back remote_video oEmbed iframes until consent'),
      '#default_value' => $oembed_blocking,
      '#description' => $this->t('Rewrites YouTube and Vimeo oEmbed iframes before page delivery so third-party embeds do not pre-fetch before consent.'),
    ];

    $form['paid_mode_studio'] = [
      '#type' => 'details',
      '#title' => $this->t('Paid Mode Studio (1-Click Design Match, Banner Customizer &amp; Cookie Visibility)'),
      '#open' => TRUE,
      'studio_container' => [
        '#markup' => '<div id="getcookies-paid-studio-root" class="gc-studio-root"><div class="gc-studio-loading">' . $this->t('Loading GetCookies Paid Mode Studio...') . '</div></div>',
      ],
    ];

    $form['footer_tip'] = [
      '#type' => 'details',
      '#title' => $this->t('Footer "Cookie Preferences" link'),
      '#open' => FALSE,
      'info' => [
        '#markup' => $this->t(
          '<p>Place the <strong>Cookie Preferences Link (GetCookies)</strong> block in your Footer region under <em>Structure &rarr; Block layout</em>, or add this HTML link anywhere:</p><pre><code>&lt;a href="#cookie-settings" onclick="window.GetCookies&amp;&amp;window.GetCookies.show();return false;"&gt;Cookie Preferences&lt;/a&gt;</code></pre>'
        ),
      ],
    ];

    $block_layout_url = '';
    try {
      $block_layout_url = Url::fromRoute('block.admin_display')->toString();
    }
    catch (\Throwable $e) {
      $block_layout_url = '';
    }

    $upgrade_url = $domain_id !== ''
      ? 'https://getcookies.co/billing?domain=' . rawurlencode($domain_id) . '&utm_source=cms_plugin'
      : 'https://getcookies.co/pricing?utm_source=cms_plugin';

    $form['#attached']['library'][] = 'getcookies/admin';
    $form['#attached']['drupalSettings']['getcookiesConnect'] = [
      'connectUrl' => $connect_url,
      'state' => $state,
    ];
    $form['#attached']['drupalSettings']['getcookiesAdmin'] = [
      'apiUrl' => 'https://getcookies.co',
      'domainId' => $domain_id,
      'pluginToken' => $plugin_token,
      'siteUrl' => $site_url,
      'connectUrl' => $connect_url,
      'upgradeUrl' => $upgrade_url,
      'blockLayoutUrl' => $block_layout_url,
    ];

    return parent::buildForm($form, $form_state);
  }

  /**
   * {@inheritdoc}
   */
  public function validateForm(array &$form, FormStateInterface $form_state): void {
    $enabled = (bool) $form_state->getValue('enabled');
    $standalone = (bool) $form_state->getValue('standalone_free_mode');
    $extracted = self::extractDomainId((string) $form_state->getValue('domain_id'));
    $form_state->setValue('domain_id', $extracted);
    $form_state->setValue('plugin_token', trim((string) $form_state->getValue('plugin_token')));

    if ($extracted !== '' && !self::isValidUuid($extracted)) {
      $form_state->setErrorByName(
        'domain_id',
        $this->t('Enter a valid 36-character Domain UUID (or paste the full GetCookies loader snippet).')
      );
    }
    elseif ($enabled && $extracted === '' && !$standalone) {
      $form_state->setErrorByName(
        'domain_id',
        $this->t('A GetCookies Domain ID is required when Free Standalone Mode is disabled.')
      );
    }

    parent::validateForm($form, $form_state);
  }

  /**
   * {@inheritdoc}
   */
  public function submitForm(array &$form, FormStateInterface $form_state): void {
    $this->config('getcookies.settings')
      ->set('enabled', (bool) $form_state->getValue('enabled'))
      ->set('standalone_free_mode', (bool) $form_state->getValue('standalone_free_mode'))
      ->set('domain_id', (string) $form_state->getValue('domain_id'))
      ->set('plugin_token', trim((string) $form_state->getValue('plugin_token')))
      ->set('oembed_blocking', (bool) $form_state->getValue('oembed_blocking'))
      ->save();

    if (\Drupal::hasService('cache_tags.invalidator')) {
      \Drupal::service('cache_tags.invalidator')->invalidateTags([
        'config:getcookies.settings',
        'getcookies:declaration',
      ]);
    }

    parent::submitForm($form, $form_state);
  }

}
