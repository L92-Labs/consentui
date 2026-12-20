<?php
// Merge into the child theme's functions.php.
add_action('wp_enqueue_scripts', function () {
    if (class_exists('WooCommerce')) {
        wp_enqueue_script('store-cart-consent', get_stylesheet_directory_uri() . '/cart.js', [], '1.0', false);
    }
});
