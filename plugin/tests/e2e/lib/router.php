<?php
$p = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
if ($p !== '/' && is_file($_SERVER['DOCUMENT_ROOT'] . $p) && substr($p, -4) !== '.php') return false;
if ($p !== '/' && is_file($_SERVER['DOCUMENT_ROOT'] . $p)) { require $_SERVER['DOCUMENT_ROOT'] . $p; return; }
$_SERVER['SCRIPT_NAME'] = '/index.php';
require $_SERVER['DOCUMENT_ROOT'] . '/index.php';
