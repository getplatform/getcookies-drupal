<?php

declare(strict_types=1);

namespace Drupal\getcookies\Plugin\Block;

use Drupal\Core\Block\BlockBase;
use Drupal\Core\Form\FormStateInterface;

/**
 * Provides an auto-updated GDPR "Cookie Declaration" block (Starter+ plans).
 *
 * @Block(
 *   id = "getcookies_cookie_declaration",
 *   admin_label = @Translation("Cookie Declaration (GetCookies)"),
 *   category = @Translation("Privacy")
 * )
 */
class CookieDeclarationBlock extends BlockBase {

  /**
   * {@inheritdoc}
   */
  public function defaultConfiguration(): array {
    return [
      'layout' => '',
    ] + parent::defaultConfiguration();
  }

  /**
   * {@inheritdoc}
   */
  public function blockForm($form, FormStateInterface $form_state): array {
    $form['layout'] = [
      '#type' => 'select',
      '#title' => $this->t('Layout'),
      '#default_value' => $this->configuration['layout'] ?? '',
      '#options' => [
        '' => $this->t('Use GetCookies dashboard setting'),
        'accordion' => $this->t('Collapsible categories (accordion)'),
        'table' => $this->t('Open category tables'),
        'cards' => $this->t('Cookie cards'),
        'flat' => $this->t('Single flat table'),
      ],
    ];
    return $form;
  }

  /**
   * {@inheritdoc}
   */
  public function blockSubmit($form, FormStateInterface $form_state): void {
    $this->configuration['layout'] = (string) $form_state->getValue('layout', '');
  }

  /**
   * {@inheritdoc}
   */
  public function build(): array {
    $config = \Drupal::config('getcookies.settings');
    $raw = trim((string) ($config->get('domain_id') ?? ''));
    if ($raw === '' || !preg_match('/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i', $raw, $matches)) {
      return [];
    }
    $domain_id = strtolower($matches[0]);
    $lang = substr(\Drupal::languageManager()->getCurrentLanguage()->getId(), 0, 2);
    $layout = (string) ($this->configuration['layout'] ?? '');

    return [
      '#type' => 'inline_template',
      '#template' => '<div id="getcookies-declaration" data-getcookies-declaration="true" data-domain-id="{{ domain_id }}" data-language="{{ lang }}"{% if layout %} data-layout="{{ layout }}"{% endif %}></div><script src="https://getcookies.co/api/v1/widget/cookie-declaration.js" async></script>',
      '#context' => [
        'domain_id' => $domain_id,
        'lang' => $lang,
        'layout' => $layout,
      ],
      '#cache' => [
        'tags' => ['config:getcookies.settings', 'getcookies:declaration'],
        'contexts' => ['languages:language_interface'],
      ],
    ];
  }

}
