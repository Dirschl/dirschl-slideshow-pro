<?php
/**
 * Copy to config.php on the show host (same directory as index.php).
 * The same host can serve both public shows and private photos.
 */
return array(
    // The existing WordPress installation key is used for the initial pairing.
    'api_key' => 'CHANGE_ME',

    // Docroot of this vhost (parent of _sp/). Empty = auto-detect.
    'shows_root' => '',

    // Public base URL for this host.
    'public_url' => 'https://shows.example.org',

    // One directory outside all public document roots, with permissions 0700.
    'private_root' => '',
);
