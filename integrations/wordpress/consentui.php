<?php
/**
 * Plugin Name: ConsentUI
 * Description: Publish one hosted ConsentUI notice. Configure in Settings → ConsentUI.
 * Version: 1.6.0
 * License: MIT
 */
if (!defined('ABSPATH')) exit;

function consentui_project_id($value) {
    return is_string($value) && preg_match('/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/iD', trim($value))
        ? strtolower(trim($value)) : '';
}

add_action('admin_init', function () {
    register_setting('consentui', 'consentui_project', [
        'type' => 'string',
        'sanitize_callback' => function ($value) {
            $id = consentui_project_id($value);
            if (!$id && $value !== '') {
                add_settings_error('consentui_project', 'invalid_id', 'Enter a valid ConsentUI project UUID.');
                return get_option('consentui_project', '');
            }
            return $id;
        },
    ]);
});
add_action('admin_menu', function () {
    add_options_page('ConsentUI', 'ConsentUI', 'manage_options', 'consentui', function () {
        if (!current_user_can('manage_options')) return;
        echo '<div class="wrap"><h1>ConsentUI</h1>';
        if (defined('CONSENTUI_PROJECT')) {
            echo '<p>The project is managed by CONSENTUI_PROJECT in wp-config.php.</p>';
        } else {
            echo '<form action="options.php" method="post">';
            settings_fields('consentui');
            printf('<label>Project UUID <input name="consentui_project" class="regular-text" value="%s"></label>', esc_attr(get_option('consentui_project', '')));
            echo '<p>Leave blank to disable. Never enter a workspace key. Remove unconditional tracker plugins before publishing.</p>';
            submit_button();
            echo '</form>';
        }
        echo '</div>';
    });
});
add_action('wp_head', function () {
    $id = consentui_project_id(defined('CONSENTUI_PROJECT') ? CONSENTUI_PROJECT : get_option('consentui_project', ''));
    $src = defined('CONSENTUI_SRC') ? CONSENTUI_SRC : 'https://consentui-beta.loiu92.workers.dev/consent.js';
    if (!$id || !is_string($src) || !preg_match('~^https://[a-z0-9.-]+(?::[0-9]+)?/consent\.js$~iD', $src)) return;
    printf('<script defer src="%s" data-project="%s" data-consentui-loader></script>' . "\n", esc_url($src), esc_attr($id));
}, 1);
