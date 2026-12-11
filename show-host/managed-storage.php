<?php

const SP_PRIVATE_MAX_JSON = 1024 * 1024;

function sp_private_path_inside($path, $parent) {
    $parent = rtrim($parent, DIRECTORY_SEPARATOR);
    return $path === $parent || strpos($path, $parent . DIRECTORY_SEPARATOR) === 0;
}

function sp_private_web_roots($config) {
    $shows_root = trim((string) ($config['shows_root'] ?? '')) ?: dirname(__DIR__);
    $roots = array($_SERVER['DOCUMENT_ROOT'] ?? '', dirname(__DIR__), $shows_root);
    return array_filter(array_map('realpath', array_filter($roots)));
}

function sp_private_root($config) {
    // The operator must also keep this directory outside any other domain or alias.
    $configured = $config['private_root'] ?? '';
    $root = is_string($configured) && strpos($configured, '/') === 0 ? realpath($configured) : false;
    if (!$root || rtrim($configured, '/') !== $root || !is_dir($root) || !is_writable($root)
        || (fileperms($root) & 0777) !== 0700 || empty($_SERVER['DOCUMENT_ROOT'])
        || !realpath($_SERVER['DOCUMENT_ROOT'])) {
        return false;
    }
    foreach (sp_private_web_roots($config) as $public) {
        if (sp_private_path_inside($root, $public) || sp_private_path_inside($public, $root)) {
            return false;
        }
    }
    return $root;
}

function sp_private_base_url($config) {
    $url = rtrim((string) ($config['public_url'] ?? ''), '/');
    $parts = parse_url($url);
    if (empty($_SERVER['HTTPS']) || strtolower($_SERVER['HTTPS']) === 'off'
        || ($parts['scheme'] ?? '') !== 'https' || empty($parts['host'])
        || isset($parts['user']) || isset($parts['pass']) || isset($parts['query']) || isset($parts['fragment'])
        || filter_var($url, FILTER_VALIDATE_URL) === false) {
        return false;
    }
    $host = strtolower($_SERVER['HTTP_HOST'] ?? '');
    $configured_host = strtolower($parts['host']);
    $port = $parts['port'] ?? 443;
    if ($host !== $configured_host . ':' . $port && ($port !== 443 || $host !== $configured_host)) {
        return false;
    }
    return $url . '/_sp/';
}

function sp_private_escape($text) {
    return htmlspecialchars($text, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

function sp_private_read_json($path) {
    $json = @file_get_contents($path, false, null, 0, SP_PRIVATE_MAX_JSON + 1);
    return is_string($json) && strlen($json) <= SP_PRIVATE_MAX_JSON ? json_decode($json, true) : null;
}

function sp_private_lock($directory, $operation) {
    $lock = @fopen($directory . '/publish.lock', $operation === LOCK_EX ? 'c' : 'r');
    if (!$lock) {
        return false;
    }
    if (!flock($lock, $operation)) {
        fclose($lock);
        return false;
    }
    return $lock;
}
