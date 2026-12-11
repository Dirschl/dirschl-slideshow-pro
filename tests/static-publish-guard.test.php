<?php
// Run with php tests/static-publish-guard.test.php.
define('ABSPATH', __DIR__ . '/');
function add_action(...$parameters) {}
function is_wp_error($value) { return $value instanceof WP_Error; }
class WP_Error {
    public $code;
    public function __construct($code) { $this->code = $code; }
}

require __DIR__ . '/../wordpress/slideshow-pro/includes/gallery-source.php';
require __DIR__ . '/../wordpress/slideshow-pro/includes/protected-download.php';
require __DIR__ . '/../wordpress/slideshow-pro/includes/rest-publish.php';

function check($condition, $message) {
    if (!$condition) {
        throw new RuntimeException($message);
    }
}

$workspace = sys_get_temp_dir() . '/slideshow-static-test-' . bin2hex(random_bytes(6));
mkdir($workspace, 0700);
mkdir($workspace . '/source', 0700);
mkdir($workspace . '/current', 0700);
$source = $workspace . '/source';
$current = $workspace . '/current';
$public = array(
    'accessMode' => 'public',
    'publicEnabled' => true,
    'mediaGate' => false,
    'accessToken' => null,
    'downloadsEnabled' => false
);

try {
    check(is_wp_error(slideshow_pro_validate_static_bundle($source)), 'Missing configuration must be refused');

    foreach (array('token', 'token_email') as $mode) {
        file_put_contents($source . '/show.json', json_encode(array_merge($public, array(
            'accessMode' => $mode, 'publicEnabled' => false, 'mediaGate' => true
        ))));
        check(is_wp_error(slideshow_pro_validate_static_bundle($source)), 'Private package must be refused');
    }

    file_put_contents($source . '/show.json', json_encode($public));
    check(slideshow_pro_validate_static_bundle($source) === true, 'Public package must be accepted');
    copy($source . '/show.json', $current . '/show.json');
    unlink($source . '/show.json');
    check(slideshow_pro_validate_static_bundle($source, $current) === true, 'Public delta must be accepted');
    file_put_contents($source . '/show.json', '{');
    check(is_wp_error(slideshow_pro_validate_static_bundle($source, $current)), 'Invalid new configuration must be refused');

    file_put_contents($source . '/show.json', json_encode($public));
    mkdir($source . '/download', 0700);
    file_put_contents($source . '/download/synthetic.jpg', 'test fixture');
    check(is_wp_error(slideshow_pro_validate_static_bundle($source)), 'Original file requires download consent');

    $public['downloadsEnabled'] = true;
    file_put_contents($source . '/show.json', json_encode($public));
    check(slideshow_pro_validate_static_bundle($source) === true, 'Public originals are permitted when enabled');

    $public['downloadEmailVerification'] = true;
    file_put_contents($source . '/show.json', json_encode($public));
    check(is_wp_error(slideshow_pro_validate_static_bundle($source)), 'Verified originals must be refused for static publishing');

    echo "WordPress static publishing guard passed.\n";
} finally {
    foreach (array($source . '/download/synthetic.jpg', $source . '/show.json', $current . '/show.json') as $file) {
        if (is_file($file)) unlink($file);
    }
    foreach (array($source . '/download', $source, $current, $workspace) as $dir) {
        if (is_dir($dir)) rmdir($dir);
    }
}
