<?php

function sp_managed_host($config) {
    $base = sp_private_base_url($config);
    return $base ? substr($base, 0, -strlen('/_sp/')) : false;
}

function sp_managed_storage($config) {
    $root = sp_private_root($config);
    if (!$root) {
        return false;
    }
    $dir = $root . '/managed';
    if (!is_dir($dir) && !@mkdir($dir, 0700) && !is_dir($dir)) {
        return false;
    }
    return realpath($dir) === $dir ? $dir : false;
}

function sp_managed_save($path, $value) {
    $data = json_encode($value, JSON_UNESCAPED_SLASHES);
    $temp = tempnam(dirname($path), '.sp-');
    if (!$temp || !$data) {
        return false;
    }
    $ok = file_put_contents($temp, $data) === strlen($data) && rename($temp, $path);
    if (!$ok) {
        @unlink($temp);
    }
    return $ok;
}

function sp_managed_rules($host) {
    $path = parse_url($host, PHP_URL_PATH) ?? '';
    return "Options -Indexes\nRewriteEngine On\nRewriteRule ^ " . $path . "/_sp/index.php [END]\n";
}

function sp_managed_install_rules($dir, $host) {
    if (!sp_ensure_dir($dir)) {
        return false;
    }
    $path = $dir . '/.htaccess';
    $rules = sp_managed_rules($host);
    if (!is_link($path) && is_file($path) && file_get_contents($path) === $rules) {
        return true;
    }
    $temp = tempnam($dir, '.sp-route-');
    if (!$temp) {
        return false;
    }
    $ok = file_put_contents($temp, $rules) === strlen($rules) && chmod($temp, 0644) && rename($temp, $path);
    if (!$ok) {
        @unlink($temp);
    }
    return $ok;
}

function sp_managed_is_stub($dir, $host) {
    return is_dir($dir) && !is_link($dir)
        && array_diff(scandir($dir) ?: array(), array('.', '..', '.htaccess')) === array()
        && (!file_exists($dir . '/.htaccess') || @file_get_contents($dir . '/.htaccess') === sp_managed_rules($host));
}

function sp_managed_pair($root, $host, $shows_root, $body) {
    $key = $body['publicKey'] ?? '';
    $issuer = $body['issuer'] ?? '';
    $url = is_string($issuer) ? parse_url($issuer) : false;
    if (!$root || !$host || !function_exists('sodium_crypto_sign_verify_detached')) {
        sp_error('managed_setup', 'Der Show-Host benötigt HTTPS, PHP-Sodium und den geschützten Speicherordner.', 503);
    }
    if ((@stat($root)['dev'] ?? null) !== (@stat($shows_root)['dev'] ?? null)) {
        sp_error('managed_storage', 'Der geschützte Speicher und der Show-Ordner müssen auf demselben Dateisystem liegen.', 503);
    }
    if (!is_string($key) || !preg_match('/\A[a-f0-9]{64}\z/D', $key)
        || !$url || filter_var($issuer, FILTER_VALIDATE_URL) === false
        || ($url['scheme'] ?? '') !== 'https' || isset($url['user']) || isset($url['pass'])
        || isset($url['query']) || isset($url['fragment'])) {
        sp_error('managed_pair', 'Ungültige Kopplungsdaten.');
    }

    $lock = sp_private_lock($root, LOCK_EX);
    if (!$lock) {
        sp_error('managed_pair', 'Kopplungsspeicher ist nicht verfügbar.', 503);
    }
    $pin = $root . '/issuer.json';
    $existing = sp_private_read_json($pin);
    $binding = array('issuer' => $issuer, 'publicKey' => $key, 'host' => $host);
    if (is_file($pin) && $existing !== $binding) {
        sp_error('managed_pair', 'Der Show-Host ist bereits mit einem anderen WordPress-Plugin gekoppelt.', 409);
    }
    if (!is_file($pin) && !sp_managed_save($pin, $binding)) {
        sp_error('managed_pair', 'Die Kopplung konnte nicht gespeichert werden.', 503);
    }

    $probe = $shows_root . '/_sp-route-check';
    if ((is_dir($probe) && !sp_managed_is_stub($probe, $host)) || !sp_managed_install_rules($probe, $host)) {
        sp_error('managed_route', 'Der Show-Host kann den Apache-Routing-Test nicht einrichten.', 503);
    }
    sp_json(array('ok' => true, 'protocol' => 'managed-shows-v1'));
}

function sp_managed_decode($token, $pin) {
    if (!$pin || !function_exists('sodium_crypto_sign_verify_detached')
        || !preg_match('/\A[a-f0-9]{64}\z/D', $pin['publicKey'] ?? '')
        || !is_string($token) || strlen($token) > 4096
        || !preg_match('/\A([A-Za-z0-9_-]+)\.([a-f0-9]{128})\z/D', $token, $parts)
        || !sodium_crypto_sign_verify_detached(hex2bin($parts[2]), $parts[1], hex2bin($pin['publicKey']))) {
        return null;
    }
    $claims = json_decode(base64_decode(strtr($parts[1], '-_', '+/'), true), true);
    return is_array($claims) && ($claims['iss'] ?? '') === $pin['issuer'] && ($claims['aud'] ?? '') === $pin['host']
        ? $claims : null;
}

function sp_managed_dir($root, $scope, $slug) {
    $parent = $root . '/' . $scope;
    if ((!is_dir($parent) && !@mkdir($parent, 0700) && !is_dir($parent)) || realpath($parent) !== $parent) {
        sp_error('managed_storage', 'Der Verwaltungsspeicher ist nicht verfügbar.', 503);
    }
    return $parent . '/' . $slug;
}

function sp_managed_lock_show($root, $slug) {
    $dir = sp_managed_dir($root, 'shows', $slug);
    if ((!is_dir($dir) && !@mkdir($dir, 0700) && !is_dir($dir)) || realpath($dir) !== $dir) {
        sp_error('managed_storage', 'Der Show-Speicher ist nicht verfügbar.', 503);
    }
    $lock = sp_private_lock($dir, LOCK_EX);
    if (!$lock) {
        sp_error('managed_storage', 'Die Show konnte nicht gesperrt werden.', 503);
    }
    return array($dir, $lock);
}

function sp_managed_prepare($root, $pin, $shows_root, $dir, $state, $grant, $body) {
    if ((@stat($root)['dev'] ?? null) !== (@stat($shows_root)['dev'] ?? null)) {
        sp_error('managed_storage', 'Der geschützte Speicher und der Show-Ordner müssen auf demselben Dateisystem liegen.', 503);
    }
    $mode = $grant['mode'];
    $slug = $grant['slug'];
    $public = sp_show_dir($shows_root, $slug);
    $payload = sp_managed_dir($root, 'payloads', $slug);
    $code = $body['code'] ?? '';
    $magic = $body['emailPolicy'] ?? null;
    if (in_array($mode, array('token', 'token_email'), true)
        && (!is_string($code) || !preg_match('/\A[a-zA-Z0-9_-]{32,64}\z/D', $code)
            || !hash_equals($grant['code'] ?? '', hash('sha256', $code)))) {
        sp_error('managed_code', 'Ungültiger Zugriffscode.');
    }
    if ($mode === 'token_email') {
        $claims = sp_managed_decode($magic, $pin);
        if (($claims['scope'] ?? '') !== 'email-policy' || ($claims['show'] ?? '') !== $grant['show']
            || ($claims['slug'] ?? '') !== $slug || !password_verify($code, $claims['hash'])) {
            sp_error('managed_email', 'Ungültige Magic-Link-Einstellung.', 403);
        }
    }

    if (!$state) {
        if ($grant['scope'] !== 'publish' && !($grant['scope'] === 'visibility' && is_file($public . '/index.html'))) {
            sp_error('managed_show', 'Die Show wurde noch nicht veröffentlicht.', 404);
        }
        $state = array('show' => $grant['show'], 'mode' => 'pending');
    }
    if (!is_int($grant['serial'] ?? null) || ($state['serial'] ?? 0) > $grant['serial']) {
        sp_error('managed_serial', 'Für diese Show gibt es bereits eine neuere Berechtigung.', 409);
    }
    // Reserve the grant before moving files, so an older upload cannot undo a protection change.
    $state['serial'] = $grant['serial'];
    $state['pending'] = true;
    if (!sp_managed_save($dir . '/policy.json', $state)) {
        sp_error('managed_storage', 'Die Show konnte nicht übernommen werden.', 503);
    }
    if (is_link($payload)) {
        sp_error('managed_path', 'Ungültiger Speicherpfad.', 503);
    }
    if ($mode === 'public') {
        if (is_dir($payload)) {
            if (is_dir($public)) {
                if (!sp_managed_is_stub($public, $pin['host'])) {
                    sp_error('managed_path', 'Öffentlicher und geschützter Ordner existieren gleichzeitig.', 409);
                }
                if ((is_file($public . '/.htaccess') && !unlink($public . '/.htaccess')) || !rmdir($public)) {
                    sp_error('managed_path', 'Der öffentliche Ordner konnte nicht vorbereitet werden.', 503);
                }
            }
            if (!@rename($payload, $public)) {
                sp_error('managed_move', 'Der öffentliche Ordner konnte nicht aktiviert werden.', 503);
            }
        }
        if (!sp_managed_install_rules($public, $pin['host'])) {
            sp_error('managed_route', 'Das Show-Routing konnte nicht installiert werden.', 503);
        }
    } else {
        if (is_dir($public) && !sp_managed_is_stub($public, $pin['host'])) {
            if (file_exists($payload) || !@rename($public, $payload)) {
                sp_error('managed_move', 'Der bisherige öffentliche Ordner konnte nicht sicher verschoben werden.', 503);
            }
        }
        if ((!is_dir($payload) && !@mkdir($payload, 0700)) || !sp_managed_install_rules($public, $pin['host'])) {
            sp_error('managed_route', 'Der geschützte Ordner konnte nicht aktiviert werden.', 503);
        }
    }

    $same = $state['mode'] === $mode && (in_array($mode, array('public', 'revoked'), true)
        || (!empty($state['hash']) && password_verify($code, $state['hash'])));
    $next = $same ? $state : array(
        'show' => $grant['show'], 'mode' => $mode,
        'hash' => in_array($mode, array('token', 'token_email'), true) ? password_hash($code, PASSWORD_DEFAULT) : null,
        'session' => bin2hex(random_bytes(32)),
        'emailPolicy' => $mode === 'token_email' ? $magic : null,
    );
    $next['serial'] = $grant['serial'];
    $next['pending'] = false;
    if (!sp_managed_save($dir . '/policy.json', $next)) {
        sp_error('managed_storage', 'Die Zugriffsregel konnte nicht gespeichert werden.', 503);
    }

    sp_json(array('ok' => true, 'mode' => $mode, 'url' => $pin['host'] . '/' . rawurlencode($slug) . '/'));
}

function sp_managed_ticket($state, $expires) {
    return $expires . '.' . hash_hmac('sha256', (string) $expires, $state['session']);
}

function sp_managed_cookie($state, $slug) {
    return '__Host-sp-' . substr(hash('sha256', $state['show'] . ':' . $slug), 0, 40);
}

function sp_managed_has_session($state, $slug) {
    $ticket = $_COOKIE[sp_managed_cookie($state, $slug)] ?? '';
    return is_string($ticket) && preg_match('/\A(\d{10})\.[a-f0-9]{64}\z/D', $ticket, $parts)
        && (int) $parts[1] > time() && hash_equals(sp_managed_ticket($state, (int) $parts[1]), $ticket);
}

function sp_managed_sign_in($state, $slug, $url) {
    $end = time() + 3600;
    setcookie(sp_managed_cookie($state, $slug), sp_managed_ticket($state, $end), array(
        'expires' => $end, 'path' => '/', 'secure' => true, 'httponly' => true, 'samesite' => 'Lax',
    ));
    header('Location: ' . $url, true, 303);
    exit;
}

function sp_managed_mail($pin, $state, $code, $email) {
    $url = $pin['issuer'] . '/?rest_route=/slideshow-pro/v1/managed/magic';
    $body = json_encode(array('email' => $email, 'code' => $code, 'policy' => $state['emailPolicy']));
    $curl = curl_init($url);
    curl_setopt_array($curl, array(
        CURLOPT_POST => true, CURLOPT_POSTFIELDS => $body, CURLOPT_HTTPHEADER => array('Content-Type: application/json'),
        CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 12, CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_PROTOCOLS => CURLPROTO_HTTPS,
    ));
    $response = curl_exec($curl);
    $status = curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
    curl_close($curl);
    return $status === 200 && (json_decode((string) $response, true)['ok'] ?? false) === true;
}

function sp_managed_login($state, $slug, $url, $pin, $dir) {
    $email_required = $state['mode'] === 'token_email';
    $message = '';
    if (($_SERVER['REQUEST_METHOD'] ?? '') === 'POST') {
        $code = $_POST['access'] ?? '';
        $ip = (string) ($_SERVER['REMOTE_ADDR'] ?? '');
        $window = (int) floor(time() / 900);
        $attempt = $dir . '/login.json';
        $key = hash('sha256', $ip);
        $attempts = sp_private_read_json($attempt);
        $attempts = ($attempts['window'] ?? 0) === $window ? $attempts : array('window' => $window, 'visitors' => array());
        $count = $attempts['visitors'][$key] ?? 0;
        if ($count >= 10 || (!isset($attempts['visitors'][$key]) && count($attempts['visitors']) >= 512)) {
            http_response_code(429);
            $message = 'Zu viele Zugriffsversuche. Bitte warte einige Minuten.';
        } elseif (!is_string($code) || strlen($code) > 64 || !password_verify($code, $state['hash'])) {
            $attempts['visitors'][$key] = $count + 1;
            if (!sp_managed_save($attempt, $attempts)) {
                http_response_code(503);
                $message = 'Die Anmeldung ist vorübergehend nicht verfügbar.';
            } else {
                http_response_code(403);
                $message = 'Der Zugriffscode ist ungültig.';
            }
        } elseif (!$email_required) {
            sp_managed_sign_in($state, $slug, $url);
        } else {
            $email = $_POST['email'] ?? '';
            $ok = is_string($email) && strlen($email) <= 191 && filter_var($email, FILTER_VALIDATE_EMAIL)
                && function_exists('curl_init') && sp_managed_mail($pin, $state, $code, $email);
            $message = $ok ? 'Der Zugriffslink wurde verschickt.' : 'Der Zugriffslink konnte nicht verschickt werden.';
        }
    }
    header('Content-Type: text/html; charset=UTF-8');
    header("Content-Security-Policy: default-src 'none'; form-action 'self'; base-uri 'none'; style-src 'unsafe-inline'");
    ?>
<!doctype html>
<html lang="de">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Geschützte Slideshow</title>
<style>body{margin:2rem auto;max-width:28rem;padding:0 1rem;font:1rem/1.5 system-ui;background:#151619;color:white}label,input,button{display:block;font:inherit;margin:.5rem 0}input,button{padding:.4rem}</style>
<h1>Geschützte Slideshow</h1>
<?php if ($message) : ?><p role="status"><?php echo sp_private_escape($message); ?></p><?php endif; ?>
<form method="post" action="<?php echo sp_private_escape($url); ?>" target="_top">
<label for="sp-code">Zugriffscode</label>
<input id="sp-code" name="access" type="password" maxlength="64" required>
<?php if ($email_required) : ?>
<label for="sp-email">E-Mail</label>
<input id="sp-email" name="email" type="email" maxlength="191" required>
<?php endif; ?>
<button type="submit"><?php echo $email_required ? 'Zugriffslink anfordern' : 'Show öffnen'; ?></button>
</form>
</html>
    <?php
    exit;
}

function sp_managed_serve($directory, $relative, $method) {
    $mime = array(
        'html' => 'text/html; charset=UTF-8', 'js' => 'application/javascript', 'json' => 'application/json',
        'txt' => 'text/plain; charset=UTF-8', 'jpg' => 'image/jpeg', 'jpeg' => 'image/jpeg',
        'png' => 'image/png', 'gif' => 'image/gif', 'svg' => 'image/svg+xml', 'webp' => 'image/webp',
        'mp4' => 'video/mp4', 'm4a' => 'audio/mp4', 'mp3' => 'audio/mpeg',
    );
    $top = array('index.html', 'DIVI-IFRAME.html', 'show.json', 'gallery.json', 'manifest.json', 'show.meta.json', 'SHORTCODE.txt', 'README.txt');
    if (!in_array($relative, $top, true)
        && !preg_match('#\A(?:media|download)/[a-zA-Z0-9_-]+\.[a-zA-Z0-9]+\z#D', $relative)) {
        http_response_code(404);
        exit;
    }
    $path = $directory . '/' . $relative;
    if (!is_file($path) || realpath($path) !== $path) {
        http_response_code(404);
        exit;
    }
    $ext = strtolower(pathinfo($path, PATHINFO_EXTENSION));
    $size = filesize($path);
    $start = 0;
    $end = $size - 1;
    $range = $_SERVER['HTTP_RANGE'] ?? '';
    if ($range !== '' && preg_match('/\Abytes=(\d{0,16})-(\d{0,16})\z/D', $range, $parts)) {
        $start = $parts[1] === '' ? max(0, $size - (int) $parts[2]) : (int) $parts[1];
        $end = $parts[2] === '' || $parts[1] === '' ? $end : min($end, (int) $parts[2]);
    }
    if ($range !== '') {
        if ($start > $end || empty($parts) || ($parts[1] === '' && $parts[2] === '')) {
            header('Content-Range: bytes */' . $size);
            http_response_code(416);
            exit;
        }
        http_response_code(206);
        header('Content-Range: bytes ' . $start . '-' . $end . '/' . $size);
    }
    header('Content-Type: ' . ($mime[$ext] ?? 'application/octet-stream'));
    header('Accept-Ranges: bytes');
    header('Content-Length: ' . ($end - $start + 1));
    if (strpos($relative, 'download/') === 0) {
        header('Content-Disposition: attachment');
    }
    if ($method === 'HEAD') {
        exit;
    }
    $file = fopen($path, 'rb');
    fseek($file, $start);
    $stream = fopen('php://output', 'wb');
    stream_copy_to_stream($file, $stream, $end - $start + 1);
    fclose($file);
    fclose($stream);
    exit;
}

function sp_managed_view($root, $host, $shows_root) {
    $path = parse_url($_SERVER['REQUEST_URI'] ?? '', PHP_URL_PATH);
    $base = parse_url($host, PHP_URL_PATH) ?? '';
    $relative = is_string($path) && strpos($path, $base . '/') === 0 ? substr($path, strlen($base) + 1) : '';
    if ($relative === '_sp-route-check/') {
        header('Cache-Control: no-store');
        sp_json(array('protocol' => 'managed-shows-v1'));
    }
    if (!preg_match('#\A([a-z0-9][a-z0-9-]{0,127})(?:/(.*))?\z#D', $relative, $parts)) {
        http_response_code(404);
        exit;
    }

    $slug = $parts[1];
    $method = $_SERVER['REQUEST_METHOD'] ?? '';
    $asset = $parts[2] ?? '';
    $url = $host . '/' . rawurlencode($slug) . '/';
    $dir = $root . '/shows/' . $slug;
    $lock = is_dir($dir) ? sp_private_lock($dir, $method === 'POST' ? LOCK_EX : LOCK_SH) : false;
    $state = $lock ? sp_private_read_json($dir . '/policy.json') : null;
    header('Cache-Control: private, no-store, max-age=0, no-transform');
    header('Referrer-Policy: no-referrer');

    if (!$state || !empty($state['pending']) || !in_array($state['mode'], array('public', 'token', 'token_email'), true)) {
        http_response_code(404);
        exit;
    }
    $public = $state['mode'] === 'public';
    if (!$public) {
        header('Vary: Cookie', false);
        header('X-Robots-Tag: noindex, nofollow, noarchive');
        $pin = sp_private_read_json($root . '/issuer.json');
        if ($asset === '' && isset($_GET['sp_confirm']) && $state['mode'] === 'token_email') {
            $claims = sp_managed_decode($_GET['sp_confirm'], $pin);
            if (($claims['scope'] ?? '') === 'view' && ($claims['show'] ?? '') === $state['show']
                && ($claims['slug'] ?? '') === $slug && ($claims['exp'] ?? 0) > time()
                && hash_equals(hash('sha256', $state['emailPolicy']), $claims['policy'] ?? '')) {
                sp_managed_sign_in($state, $slug, $url);
            }
            http_response_code(403);
            exit;
        }
        if (!sp_managed_has_session($state, $slug)) {
            if (($asset === '' || $asset === 'index.html') && in_array($method, array('GET', 'POST'), true)) {
                sp_managed_login($state, $slug, $url, $pin, $dir);
            }
            http_response_code(404);
            exit;
        }
    }
    if (!in_array($method, array('GET', 'HEAD'), true)) {
        http_response_code(405);
        exit;
    }
    if (!isset($parts[2])) {
        header('Location: ' . $url, true, 302);
        exit;
    }
    $directory = $public ? $shows_root . '/' . $slug : $root . '/payloads/' . $slug;
    sp_managed_serve($directory, $asset ?: 'index.html', $method);
}
