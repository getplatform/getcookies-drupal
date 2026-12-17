<?php

declare(strict_types=1);

namespace Drupal\getcookies\Plugin\Block;

use Drupal\Core\Block\BlockBase;

/**
 * Provides a GDPR "Cookie Preferences" footer link block.
 *
 * @Block(
 *   id = "getcookies_preferences",
 *   admin_label = @Translation("Cookie Preferences Link (GetCookies)"),
 *   category = @Translation("Privacy")
 * )
 */
class PreferencesLinkBlock extends BlockBase {

  /**
   * {@inheritdoc}
   */
  public function build(): array {
    return [
      '#type' => 'inline_template',
      '#template' => '<a href="#cookie-settings" onclick="window.GetCookies&amp;&amp;window.GetCookies.show();return false;" class="getcookies-preferences-link">{{ label }}</a>',
      '#context' => [
        'label' => $this->t('Cookie Preferences'),
      ],
    ];
  }

}
