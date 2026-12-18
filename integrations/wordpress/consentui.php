<?php
/**
 * Plugin Name: ConsentUI
 * Description: Load ConsentUI for this site. Define CONSENTUI_PROJECT in wp-config.php.
 * Version: 1.2.0
 */
if (!defined('ABSPATH')) exit;
add_action('wp_head', function () {
    if (!defined('CONSENTUI_PROJECT') || !CONSENTUI_PROJECT) return;
    printf('<script defer src="https://consentui-beta.loiu92.workers.dev/consent.js" data-project="%s"></script>' . "\n", esc_attr(CONSENTUI_PROJECT));
}, 1);
